import { hojeSaoPaulo, somarDias } from "@/lib/periodo";
import { mensagemDeErro, registrar } from "@/lib/registro";
import { pgQuery } from "@/lib/local/pg";
import { DIAS_LOCAL_ARQUIVOS, DIAS_LOCAL_VENDAS, localPronto, vendasLocalProntas } from "@/lib/local/sync";

/**
 * Leituras no banco local, com as mesmas colunas/formatos que as consultas do réplica devolvem
 * (datas como "AAAA-MM-DD HH:MM:SS", contagens como número). Cada função devolve `null` quando o
 * banco local não cobre o pedido ou falhou — aí quem chamou segue para o réplica, como antes.
 */

const avisado = new Map<string, number>();

async function tentar<T>(nome: string, desde: string, dias: number, fn: () => Promise<T>): Promise<T | null> {
  if (!localPronto()) return null;
  if (desde.slice(0, 10) < somarDias(hojeSaoPaulo(), -dias)) return null; // mais antigo que a cópia local
  try {
    return await fn();
  } catch (e) {
    // Um aviso por consulta a cada 10 min, para não lotar o log.
    if (Date.now() - (avisado.get(nome) ?? 0) > 10 * 60_000) {
      avisado.set(nome, Date.now());
      registrar("aviso", "banco local", `${nome}: lendo do réplica (${mensagemDeErro(e)})`);
    }
    return null;
  }
}

const TS = (col: string) => `to_char(${col}, 'YYYY-MM-DD HH24:MI:SS')`;
const CONCLUIDO = `(a.processado = 1 OR a.ls IN ('concluido', 'concluído', 'sucesso'))`;
const FALHA = `(a.processado = 4 OR a.ls = 'file_not_found' OR a.ls LIKE '%erro%' OR a.ls LIKE '%fail%')`;
const BASE = `SELECT *, LOWER(COALESCE(situacao, '')) AS ls FROM arquivos WHERE NOT excluido`;

/** dashboard-edi · statsArquivos */
export function statsArquivosLocal(inicio: string, fim: string, customerId?: number) {
  return tentar("Cards de subadquirentes", inicio, DIAS_LOCAL_ARQUIVOS, () =>
    pgQuery<{ id: number; nome: string | null; total: number; concluidos: number; falhas: number; ultima_leitura: string | null; motivo: string | null }>(
      `SELECT a.customer_id AS id, s.razao_social AS nome, COUNT(*) AS total,
              COUNT(*) FILTER (WHERE ${CONCLUIDO}) AS concluidos,
              COUNT(*) FILTER (WHERE ${FALHA}) AS falhas,
              ${TS("MAX(a.criado_em)")} AS ultima_leitura,
              (array_agg(a.situacao ORDER BY a.id DESC)
                 FILTER (WHERE (a.processado = 4 OR a.ls = 'file_not_found' OR a.ls LIKE '%erro%') AND a.ls <> ''))[1] AS motivo
       FROM (${BASE}) a
       LEFT JOIN subadquirentes s ON s.customer_id = a.customer_id
       WHERE a.ls <> 'file_empty' AND a.criado_em >= $1 AND a.criado_em <= $2 ${customerId ? "AND a.customer_id = $3" : ""}
       GROUP BY a.customer_id, s.razao_social`,
      customerId ? [inicio, fim, customerId] : [inicio, fim],
    ),
  );
}

/** dashboard-edi · statsSerie (resumo diário pronto) */
export function statsSerieLocal(de: string, ate: string, customerId?: number) {
  return tentar("Série de arquivos", de, DIAS_LOCAL_ARQUIVOS, () =>
    pgQuery<{ dia: string; id: number; concluidos: number; erros: number }>(
      `SELECT to_char(dia, 'YYYY-MM-DD') AS dia, customer_id AS id, SUM(concluidos) AS concluidos, SUM(erros) AS erros
       FROM arquivos_dia
       WHERE dia >= $1::date AND dia <= $2::date ${customerId ? "AND customer_id = $3" : ""}
       GROUP BY 1, 2`,
      customerId ? [de.slice(0, 10), ate.slice(0, 10), customerId] : [de.slice(0, 10), ate.slice(0, 10)],
    ),
  );
}

/** verificar-edi · chegadas do período (dia EDI = created_at − 3 h) */
export function chegadasLocal(customerIds: number[], padroes: string[], inicio: string, fim: string) {
  return tentar("Verificação de EDI", inicio, DIAS_LOCAL_ARQUIVOS, () =>
    pgQuery<{ customers_id: number; referencia: string; processado: number | null; situacao: string | null; dia_ref: string; qtd: number }>(
      `SELECT customer_id AS customers_id, referencia, processado, situacao,
              to_char(criado_em - interval '3 hours', 'YYYY-MM-DD') AS dia_ref, COUNT(*) AS qtd
       FROM arquivos
       WHERE NOT excluido AND customer_id = ANY($1::int[]) AND referencia LIKE ANY($2::text[])
         AND criado_em >= $3 AND criado_em <= $4
       GROUP BY 1, 2, 3, 4, 5`,
      [customerIds, padroes, inicio, fim],
    ),
  );
}

/** verificar-edi · último arquivo recebido de cada EDI */
export function ultimosLocal(customerIds: number[], padroes: string[], desde: string) {
  return tentar("Último recebido", desde, DIAS_LOCAL_ARQUIVOS, () =>
    pgQuery<{ customers_id: number; referencia: string; ultimo_recebido: string }>(
      `SELECT customer_id AS customers_id, referencia, ${TS("MAX(criado_em)")} AS ultimo_recebido
       FROM arquivos
       WHERE NOT excluido AND customer_id = ANY($1::int[]) AND referencia LIKE ANY($2::text[])
         AND criado_em >= $3 AND LOWER(COALESCE(situacao, '')) <> 'file_empty'
       GROUP BY 1, 2`,
      [customerIds, padroes, desde],
    ),
  );
}

/** atrasos-edi · arquivos ainda abertos (fila/pendentes) */
export function arquivosAbertosLocal<T>(inicio: string, fim: string, customerId?: number) {
  return tentar("Arquivos abertos", inicio, DIAS_LOCAL_ARQUIVOS, () =>
    pgQuery<T>(
      `SELECT a.id, a.customer_id AS customers_id, a.referencia, a.arquivo, a.processado, a.percent, a.fila AS queue,
              ${TS("a.iniciado_em")} AS started_at, ${TS("a.criado_em")} AS created_at,
              to_char(a.criado_em - interval '3 hours', 'YYYY-MM-DD') AS dia_ref
       FROM (${BASE}) a
       WHERE a.ls <> 'file_empty' AND a.criado_em >= $1 AND a.criado_em <= $2
         AND COALESCE(a.processado, 0) IN (0, 2, 3) ${customerId ? "AND a.customer_id = $3" : ""}
       ORDER BY a.criado_em DESC
       LIMIT 400`,
      customerId ? [inicio, fim, customerId] : [inicio, fim],
    ),
  );
}

/** arquivos-api · lista do banco (quando a API não responde) */
export function arquivosListaLocal(inicio: string, fim: string, limite: number, customerId?: number) {
  return tentar("Lista de arquivos", inicio, DIAS_LOCAL_ARQUIVOS, () =>
    pgQuery<Record<string, unknown>>(
      `SELECT a.id, a.customer_id AS customers_id, s.razao_social, a.referencia, a.arquivo, a.nome, a.arquivo_retorno,
              a.situacao, a.processado, a.percent, a.tipo_edi, to_char(a.data_movimento, 'YYYY-MM-DD') AS data_movimento,
              ${TS("a.criado_em")} AS created_at
       FROM (${BASE}) a
       LEFT JOIN subadquirentes s ON s.customer_id = a.customer_id
       WHERE a.ls <> 'file_empty' AND a.criado_em >= $1 AND a.criado_em <= $2 ${customerId ? "AND a.customer_id = $4" : ""}
       ORDER BY a.id DESC
       LIMIT $3`,
      customerId ? [inicio, fim, limite, customerId] : [inicio, fim, limite],
    ),
  );
}

export type FiltroVendasLocal = { de: string; ate: string; customerIds: number[]; codigoAdquirente?: string; bandeira?: string };
type Agrupar = "cliente" | "dia" | "bandeira";

/** vendas · totais por cliente, dia ou bandeira, a partir do resumo diário */
export function vendasLocal(f: FiltroVendasLocal, por: Agrupar) {
  const chave = por === "cliente" ? "customer_id::text" : por === "dia" ? "to_char(dia, 'YYYY-MM-DD')" : "bandeira";
  const params: unknown[] = [f.de.slice(0, 10), f.ate.slice(0, 10), f.customerIds];
  let extra = "";
  if (f.codigoAdquirente) {
    params.push(String(f.codigoAdquirente));
    extra += ` AND acquirer_id = $${params.length}`;
  }
  if (f.bandeira) {
    params.push(f.bandeira.trim().toLowerCase());
    extra += ` AND LOWER(TRIM(bandeira)) = $${params.length}`;
  }
  if (!vendasLocalProntas()) return Promise.resolve(null);
  return tentar("Vendas", f.de, DIAS_LOCAL_VENDAS, () =>
    pgQuery<{ chave: string; vendas: number; conciliadas: number; valor: number; valor_conciliado: number }>(
      `SELECT ${chave} AS chave, SUM(vendas) AS vendas, SUM(conciliadas) AS conciliadas,
              SUM(valor_centavos) / 100.0 AS valor, SUM(valor_conciliado_centavos) / 100.0 AS valor_conciliado
       FROM vendas_dia
       WHERE dia >= $1::date AND dia <= $2::date AND customer_id = ANY($3::int[])${extra}
       GROUP BY 1`,
      params,
    ),
  );
}
