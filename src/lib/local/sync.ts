import type { PoolClient } from "pg";
import { sqlBandeiraBacen } from "@/lib/bandeiras-bacen";
import { query, queryAuth } from "@/lib/db";
import { hojeSaoPaulo, somarDias } from "@/lib/periodo";
import { mensagemDeErro, registrar } from "@/lib/registro";
import { classificarArquivo } from "@/lib/situacao-edi";
import { localConfigurado, migrar, pgQuery, pgTransacao } from "@/lib/local/pg";

/**
 * Sincronização réplica → banco local, a cada 5 min (instrumentation).
 * - cadastro: a cada 30 min, inteiro
 * - arquivos: últimos 3 dias (um arquivo muda de situação depois que chega); primeira carga 100 dias, dia a dia
 * - vendas: hoje e ontem; uma vez por dia (madrugada, ou se nunca rodou) os últimos 31 dias
 */

const A_CADA_MS = 5 * 60_000;
const CADASTRO_A_CADA_MS = 30 * 60_000;
const DIAS_CARGA_INICIAL = 100;
const DIAS_JANELA = 3;
const DIAS_VENDAS_COMPLETA = 31;
const VENDAS_SEMANA_A_CADA_MS = 60 * 60_000;

/** Quantos dias para trás a cópia local responde (o resto vai ao réplica). */
export const DIAS_LOCAL_ARQUIVOS = DIAS_CARGA_INICIAL - 1;
export const DIAS_LOCAL_VENDAS = DIAS_VENDAS_COMPLETA - 1;

type Fonte = "cadastro" | "arquivos" | "arquivos-inicial" | "vendas" | "vendas-completa";

type Estado = {
  rodando: boolean;
  timer?: ReturnType<typeof setInterval>;
  pronto: boolean;
  ultimoCadastro: number;
  ultimaVendasCompleta: string | null;
  ultimaVendasSemana: number;
};
const g = globalThis as unknown as { __databridgeSync?: Estado };
const estado: Estado = (g.__databridgeSync ??= { rodando: false, pronto: false, ultimoCadastro: 0, ultimaVendasCompleta: null, ultimaVendasSemana: 0 });

/** O banco local tem a carga inicial e uma sincronização de arquivos ok nos últimos 20 min. */
export function localPronto(): boolean {
  return localConfigurado() && estado.pronto;
}

/** O resumo de vendas tem o mês inteiro (carga completa de hoje ou ontem). */
export function vendasLocalProntas(): boolean {
  const ultima = estado.ultimaVendasCompleta;
  return localPronto() && ultima != null && ultima >= somarDias(hojeSaoPaulo(), -1);
}

async function registrarRodada<T extends { linhas: number }>(
  fonte: Fonte,
  janela: { de?: string; ate?: string },
  fn: () => Promise<T>,
): Promise<T> {
  const inicio = Date.now();
  const [{ id }] = await pgQuery<{ id: number }>(
    `INSERT INTO sincronizacoes (fonte, janela_de, janela_ate) VALUES ($1, $2, $3) RETURNING id`,
    [fonte, janela.de ?? null, janela.ate ?? null],
  );
  try {
    const r = await fn();
    await pgQuery(`UPDATE sincronizacoes SET terminado_em = now(), ok = true, linhas = $2, duracao_ms = $3 WHERE id = $1`, [
      id,
      r.linhas,
      Date.now() - inicio,
    ]);
    return r;
  } catch (e) {
    await pgQuery(`UPDATE sincronizacoes SET terminado_em = now(), ok = false, duracao_ms = $2, erro = $3 WHERE id = $1`, [
      id,
      Date.now() - inicio,
      mensagemDeErro(e).slice(0, 500),
    ]).catch(() => undefined);
    throw e;
  }
}

// ---------- cadastro ----------

async function sincronizarCadastro() {
  return registrarRodada("cadastro", {}, async () => {
    const [subs, vinculos] = await Promise.all([
      queryAuth<{ id: number; razao_social: string | null; cpf_cnpj: string | null }>(
        `SELECT e.id, e.razao_social, e.cpf_cnpj
         FROM empresas e
         WHERE e.id IN (SELECT DISTINCT customers_id FROM adquirentes_sftp WHERE deleted_at IS NULL AND situacao = 1 AND customers_id != 0)`,
        [],
      ),
      queryAuth<{ customers_id: number; codigo_adquirente: string | number }>(
        `SELECT DISTINCT customers_id, codigo_adquirente FROM adquirentes_sftp WHERE deleted_at IS NULL AND situacao = 1 AND customers_id != 0`,
        [],
      ),
    ]);
    const adquirentes = await query<{ code: string | number; label: string | null }>(
      `SELECT code, label FROM acquirer_list WHERE deleted_at IS NULL`,
      [],
    ).catch(() => null);
    const horarios = await query<{ customers_id: number; acquirer_id: string | number; horario_inicial_processamento_edi: string | null }>(
      `SELECT customers_id, acquirer_id, horario_inicial_processamento_edi FROM acquirers WHERE deleted_at IS NULL AND status = 1`,
      [],
    ).catch(() => null);

    await pgTransacao(async (c) => {
      await c.query(`UPDATE subadquirentes SET ativo = false`);
      for (const s of subs) {
        await c.query(
          `INSERT INTO subadquirentes (customer_id, razao_social, documento, ativo, atualizado_em) VALUES ($1, $2, $3, true, now())
           ON CONFLICT (customer_id) DO UPDATE SET razao_social = EXCLUDED.razao_social, documento = EXCLUDED.documento, ativo = true, atualizado_em = now()`,
          [Number(s.id), s.razao_social?.trim() || `Cliente ${s.id}`, s.cpf_cnpj],
        );
      }
      await c.query(`DELETE FROM vinculos_sftp`);
      for (const v of vinculos) {
        await c.query(`INSERT INTO vinculos_sftp (customer_id, codigo_adquirente) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
          Number(v.customers_id),
          String(v.codigo_adquirente),
        ]);
      }
      if (adquirentes) {
        await c.query(`DELETE FROM adquirentes`);
        for (const a of adquirentes) {
          await c.query(`INSERT INTO adquirentes (codigo, nome) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [String(a.code), a.label?.trim() || String(a.code)]);
        }
      }
      if (horarios) {
        await c.query(`DELETE FROM horarios_edi`);
        for (const h of horarios) {
          await c.query(`INSERT INTO horarios_edi (customer_id, acquirer_id, horario_inicial) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [
            Number(h.customers_id),
            String(h.acquirer_id),
            /^\d{1,2}:\d{2}(:\d{2})?$/.test(String(h.horario_inicial_processamento_edi ?? "").trim())
              ? String(h.horario_inicial_processamento_edi).trim()
              : null,
          ]);
        }
      }
    });
    estado.ultimoCadastro = Date.now();
    return { linhas: subs.length + vinculos.length + (adquirentes?.length ?? 0) + (horarios?.length ?? 0) };
  });
}

// ---------- arquivos ----------

type LinhaArquivo = {
  id: number;
  customers_id: number;
  referencia: string | null;
  tipo_edi?: string | null;
  arquivo: string | null;
  nome?: string | null;
  arquivo_retorno?: string | null;
  situacao: string | null;
  processado: number | null;
  percent?: number | string | null;
  queue?: string | number | null;
  data_movimento?: string | null;
  created_at: string;
  started_at?: string | null;
  deleted_at: string | null;
};

async function lerArquivosDoReplica(de: string, ate: string): Promise<LinhaArquivo[]> {
  try {
    return await queryAuth<LinhaArquivo>(
      `SELECT id, customers_id, referencia, tipo_edi, arquivo, nome, arquivo_retorno, situacao, processado, percent, queue,
              data_movimento, created_at, started_at, deleted_at
       FROM arquivos
       WHERE referencia LIKE 'EDI\\_%' AND created_at >= ? AND created_at < ?`,
      [de, ate],
    );
  } catch (e) {
    if (!/ER_BAD_FIELD_ERROR|Unknown column/i.test(mensagemDeErro(e))) throw e;
    return queryAuth<LinhaArquivo>(
      `SELECT id, customers_id, referencia, arquivo, situacao, processado, created_at, deleted_at
       FROM arquivos
       WHERE referencia LIKE 'EDI\\_%' AND created_at >= ? AND created_at < ?`,
      [de, ate],
    );
  }
}

function texto(v: unknown): string | null {
  if (v == null) return null;
  const t = String(v);
  return t.length ? t : null;
}

function dataOuNull(v: unknown): string | null {
  const t = texto(v);
  return t && /^\d{4}-\d{2}-\d{2}/.test(t) && !t.startsWith("0000") ? t : null;
}

async function gravarArquivos(c: PoolClient, linhas: LinhaArquivo[]) {
  for (let i = 0; i < linhas.length; i += 500) {
    const lote = linhas.slice(i, i + 500);
    const col = <K extends keyof LinhaArquivo>(k: K, f: (v: LinhaArquivo[K]) => unknown = (v) => v) => lote.map((l) => f(l[k]));
    await c.query(
      `INSERT INTO arquivos (id, customer_id, referencia, tipo_edi, arquivo, nome, arquivo_retorno, situacao, processado, estado,
                             percent, fila, data_movimento, criado_em, iniciado_em, excluido, sincronizado_em)
       SELECT u.*, now() FROM unnest($1::bigint[], $2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
                                     $9::smallint[], $10::text[], $11::numeric[], $12::text[], $13::date[], $14::timestamp[],
                                     $15::timestamp[], $16::boolean[]) AS u
       ON CONFLICT (id) DO UPDATE SET
         customer_id = EXCLUDED.customer_id, referencia = EXCLUDED.referencia, tipo_edi = EXCLUDED.tipo_edi,
         arquivo = EXCLUDED.arquivo, nome = EXCLUDED.nome, arquivo_retorno = EXCLUDED.arquivo_retorno,
         situacao = EXCLUDED.situacao, processado = EXCLUDED.processado, estado = EXCLUDED.estado,
         percent = EXCLUDED.percent, fila = EXCLUDED.fila, data_movimento = EXCLUDED.data_movimento,
         criado_em = EXCLUDED.criado_em, iniciado_em = EXCLUDED.iniciado_em, excluido = EXCLUDED.excluido,
         sincronizado_em = now()`,
      [
        col("id", Number),
        col("customers_id", Number),
        col("referencia", (v) => v ?? ""),
        col("tipo_edi", texto),
        col("arquivo", texto),
        col("nome", texto),
        col("arquivo_retorno", texto),
        col("situacao", texto),
        col("processado", (v) => (v == null ? null : Number(v))),
        lote.map((l) => classificarArquivo(l.processado == null ? null : Number(l.processado), l.situacao)),
        col("percent", (v) => (v == null || v === "" ? null : Number(v))),
        col("queue", texto),
        col("data_movimento", (v) => dataOuNull(v)?.slice(0, 10) ?? null),
        col("created_at", (v) => String(v)),
        col("started_at", dataOuNull),
        col("deleted_at", (v) => Boolean(dataOuNull(v))),
      ],
    );
  }
}

/** Mesmas regras do statsSerie no réplica (concluídos/erros) + fila e pendentes, sem os vazios. */
async function recalcularDias(c: PoolClient, de: string, ate: string) {
  await c.query(`DELETE FROM arquivos_dia WHERE dia >= $1::date AND dia <= $2::date`, [de, ate]);
  await c.query(
    `INSERT INTO arquivos_dia (dia, customer_id, concluidos, erros, na_fila, pendentes, vazios)
     SELECT criado_em::date, customer_id,
       COUNT(*) FILTER (WHERE vazio = false AND (processado = 1 OR s IN ('concluido', 'concluído', 'sucesso'))),
       COUNT(*) FILTER (WHERE vazio = false AND (processado = 4 OR s = 'file_not_found' OR s LIKE '%erro%' OR s LIKE '%fail%')),
       COUNT(*) FILTER (WHERE estado = 'na_fila'),
       COUNT(*) FILTER (WHERE estado = 'pendente'),
       COUNT(*) FILTER (WHERE vazio)
     FROM (SELECT *, LOWER(COALESCE(situacao, '')) AS s, LOWER(COALESCE(situacao, '')) = 'file_empty' AS vazio FROM arquivos) a
     WHERE NOT excluido AND criado_em >= $1::date AND criado_em < ($2::date + 1)
     GROUP BY 1, 2`,
    [de, ate],
  );
}

async function sincronizarDiasDeArquivos(fonte: Fonte, de: string, ate: string) {
  return registrarRodada(fonte, { de: `${de} 00:00:00`, ate: `${somarDias(ate, 1)} 00:00:00` }, async () => {
    const linhas = await lerArquivosDoReplica(`${de} 00:00:00`, `${somarDias(ate, 1)} 00:00:00`);
    await pgTransacao(async (c) => {
      await gravarArquivos(c, linhas);
      await recalcularDias(c, de, ate);
    });
    return { linhas: linhas.length };
  });
}

async function cargaInicialFeita(): Promise<boolean> {
  const r = await pgQuery<{ n: number }>(`SELECT COUNT(*) AS n FROM sincronizacoes WHERE fonte = 'arquivos-inicial' AND ok`);
  return (r[0]?.n ?? 0) > 0;
}

async function cargaInicial() {
  const hoje = hojeSaoPaulo();
  registrar("info", "banco local", `Carga inicial: ${DIAS_CARGA_INICIAL} dias de arquivos EDI, dia a dia`);
  let total = 0;
  for (let d = DIAS_CARGA_INICIAL; d >= 0; d -= 10) {
    const de = somarDias(hoje, -d);
    const ate = somarDias(hoje, Math.min(0, -d + 9));
    const linhas = await lerArquivosDoReplica(`${de} 00:00:00`, `${somarDias(ate, 1)} 00:00:00`);
    await pgTransacao(async (c) => {
      await gravarArquivos(c, linhas);
      await recalcularDias(c, de, ate);
    });
    total += linhas.length;
  }
  await registrarRodada("arquivos-inicial", { de: `${somarDias(hoje, -DIAS_CARGA_INICIAL)} 00:00:00`, ate: `${somarDias(hoje, 1)} 00:00:00` }, async () => ({
    linhas: total,
  }));
  registrar("ok", "banco local", `Carga inicial concluída: ${total} arquivos`);
}

// ---------- vendas ----------

async function sincronizarVendas(fonte: Fonte, de: string, ate: string) {
  return registrarRodada(fonte, { de: `${de} 00:00:00`, ate: `${ate} 23:59:59` }, async () => {
    const ids = (await pgQuery<{ customer_id: number }>(`SELECT customer_id FROM subadquirentes WHERE ativo`)).map((r) => r.customer_id);
    if (!ids.length) return { linhas: 0 };
    let total = 0;
    for (let dia = de; dia <= ate; dia = somarDias(dia, 1)) {
      const rows = await query<{
        customers_id: number;
        acquirer_id: string | number | null;
        bandeira: string | null;
        vendas: number;
        conciliadas: number;
        valor: number;
        valor_conciliado: number;
      }>(
        `SELECT t.customers_id, IFNULL(t.acquirer_id, '') AS acquirer_id, IFNULL(t.card_brand, '') AS bandeira,
                COUNT(*) AS vendas,
                SUM(CASE WHEN IFNULL(t.resolucao_adquirente, 0) = 1 THEN 1 ELSE 0 END) AS conciliadas,
                SUM(IFNULL(t.amount, 0)) AS valor,
                SUM(CASE WHEN IFNULL(t.resolucao_adquirente, 0) = 1 THEN IFNULL(t.amount, 0) ELSE 0 END) AS valor_conciliado
         FROM transactions t
         WHERE t.status = 'APPR' AND t.distributor_id IS NULL
           AND t.start_date >= ? AND t.start_date <= ?
           AND ${sqlBandeiraBacen("t.card_brand")}
           AND t.customers_id IN (?)
         GROUP BY t.customers_id, IFNULL(t.acquirer_id, ''), IFNULL(t.card_brand, '')`,
        [`${dia} 00:00:00`, `${dia} 23:59:59`, ids],
      );
      await pgTransacao(async (c) => {
        await c.query(`DELETE FROM vendas_dia WHERE dia = $1::date`, [dia]);
        for (const r of rows) {
          await c.query(
            `INSERT INTO vendas_dia (dia, customer_id, acquirer_id, bandeira, vendas, conciliadas, valor_centavos, valor_conciliado_centavos)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (dia, customer_id, acquirer_id, bandeira) DO UPDATE SET
               vendas = vendas_dia.vendas + EXCLUDED.vendas, conciliadas = vendas_dia.conciliadas + EXCLUDED.conciliadas,
               valor_centavos = vendas_dia.valor_centavos + EXCLUDED.valor_centavos,
               valor_conciliado_centavos = vendas_dia.valor_conciliado_centavos + EXCLUDED.valor_conciliado_centavos`,
            [
              dia,
              Number(r.customers_id),
              String(r.acquirer_id ?? ""),
              String(r.bandeira ?? ""),
              Number(r.vendas) || 0,
              Number(r.conciliadas) || 0,
              Math.round((Number(r.valor) || 0) * 100),
              Math.round((Number(r.valor_conciliado) || 0) * 100),
            ],
          );
        }
      });
      total += rows.length;
    }
    return { linhas: total };
  });
}

// ---------- ciclo ----------

async function ultimaOk(fonte: Fonte): Promise<string | null> {
  const r = await pgQuery<{ em: string }>(
    `SELECT to_char(MAX(terminado_em) AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS em FROM sincronizacoes WHERE fonte = $1 AND ok`,
    [fonte],
  );
  return r[0]?.em ?? null;
}

let falhaVendasCompleta = 0;

export async function sincronizar(): Promise<void> {
  if (!localConfigurado() || estado.rodando) return;
  estado.rodando = true;
  try {
    await migrar();
    const hoje = hojeSaoPaulo();

    if (Date.now() - estado.ultimoCadastro > CADASTRO_A_CADA_MS) {
      await sincronizarCadastro().catch((e) => registrar("erro", "banco local", `Cadastro: ${mensagemDeErro(e)}`));
    }

    if (!(await cargaInicialFeita())) await cargaInicial();

    // Relê os últimos 3 dias; se o app ficou parado, volta até a última sincronização boa (em blocos de 10 dias).
    const ultimaArquivos = await ultimaOk("arquivos");
    let de = somarDias(hoje, -(DIAS_JANELA - 1));
    if (ultimaArquivos && somarDias(ultimaArquivos, -1) < de) de = somarDias(ultimaArquivos, -1);
    if (de < somarDias(hoje, -DIAS_CARGA_INICIAL)) de = somarDias(hoje, -DIAS_CARGA_INICIAL);
    while (de <= hoje) {
      const ate = somarDias(de, 9) < hoje ? somarDias(de, 9) : hoje;
      await sincronizarDiasDeArquivos("arquivos", de, ate);
      de = somarDias(ate, 1);
    }
    estado.pronto = true;

    // Vendas: hoje e ontem sempre; a semana a cada hora (conciliação chega depois);
    // o mês inteiro uma vez por dia (de madrugada, ou se ainda não rodou hoje).
    estado.ultimaVendasCompleta ??= await ultimaOk("vendas-completa");
    const hora = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date()));
    const completaPendente = estado.ultimaVendasCompleta !== hoje && ((hora >= 2 && hora < 6) || !estado.ultimaVendasCompleta);
    if (completaPendente && Date.now() - falhaVendasCompleta > 30 * 60_000) {
      try {
        await sincronizarVendas("vendas-completa", somarDias(hoje, -(DIAS_VENDAS_COMPLETA - 1)), hoje);
        estado.ultimaVendasCompleta = hoje;
      } catch (e) {
        falhaVendasCompleta = Date.now(); // tenta de novo em 30 min, sem martelar o réplica
        throw e;
      }
    } else if (Date.now() - estado.ultimaVendasSemana > VENDAS_SEMANA_A_CADA_MS) {
      await sincronizarVendas("vendas", somarDias(hoje, -6), hoje);
      estado.ultimaVendasSemana = Date.now();
    } else {
      await sincronizarVendas("vendas", somarDias(hoje, -1), hoje);
    }

    await pgQuery(`DELETE FROM sincronizacoes WHERE iniciado_em < now() - interval '90 days'`);
  } catch (e) {
    registrar("erro", "banco local", `Sincronização falhou: ${mensagemDeErro(e)}`);
    // Continua "pronto" se a última sincronização boa de arquivos tem menos de 20 min.
    const r = await pgQuery<{ ok: boolean }>(
      `SELECT MAX(terminado_em) > now() - interval '20 minutes' AS ok FROM sincronizacoes WHERE fonte = 'arquivos' AND ok`,
    ).catch(() => [{ ok: false }]);
    estado.pronto = Boolean(r[0]?.ok);
  } finally {
    estado.rodando = false;
  }
}

export function iniciarSincronizacao(): void {
  if (!localConfigurado() || estado.timer) return;
  registrar("info", "banco local", "Sincronização com o banco local ligada (a cada 5 min)");
  setTimeout(() => void sincronizar(), 10_000).unref?.();
  estado.timer = setInterval(() => void sincronizar(), A_CADA_MS);
  estado.timer.unref?.();
}

export type StatusLocal = {
  configurado: boolean;
  pronto: boolean;
  rodando: boolean;
  /** Fim da última sincronização de arquivos que deu certo (ISO). */
  dadosDe: string | null;
  ultimas: { fonte: string; em: string; ok: boolean; linhas: number; duracaoMs: number | null; erro: string | null }[];
  tamanhoMb: number | null;
  arquivos: number | null;
};

export async function statusLocal(): Promise<StatusLocal> {
  if (!localConfigurado()) return { configurado: false, pronto: false, rodando: false, dadosDe: null, ultimas: [], tamanhoMb: null, arquivos: null };
  try {
    const ultimas = await pgQuery<{ fonte: string; em: string; ok: boolean; linhas: number; duracao_ms: number | null; erro: string | null }>(
      `SELECT DISTINCT ON (fonte) fonte, to_char(iniciado_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS em, COALESCE(ok, false) AS ok, linhas, duracao_ms, erro
       FROM sincronizacoes WHERE terminado_em IS NOT NULL ORDER BY fonte, iniciado_em DESC`,
    );
    const [t] = await pgQuery<{ mb: number; arquivos: number; dados_de: string | null }>(
      `SELECT ROUND(pg_database_size(current_database()) / 1048576.0)::int AS mb, (SELECT COUNT(*) FROM arquivos) AS arquivos,
              (SELECT to_char(MAX(terminado_em) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM sincronizacoes WHERE fonte = 'arquivos' AND ok) AS dados_de`,
    );
    return {
      configurado: true,
      pronto: localPronto(),
      rodando: estado.rodando,
      dadosDe: t?.dados_de ?? null,
      ultimas: ultimas.map((u) => ({ fonte: u.fonte, em: u.em, ok: u.ok, linhas: u.linhas, duracaoMs: u.duracao_ms, erro: u.erro })),
      tamanhoMb: t?.mb ?? null,
      arquivos: t?.arquivos ?? null,
    };
  } catch (e) {
    return { configurado: true, pronto: false, rodando: estado.rodando, dadosDe: null, ultimas: [{ fonte: "conexão", em: new Date().toISOString(), ok: false, linhas: 0, duracaoMs: null, erro: mensagemDeErro(e) }], tamanhoMb: null, arquivos: null };
  }
}
