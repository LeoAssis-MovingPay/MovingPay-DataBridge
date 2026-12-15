import { memoTtl } from "@/lib/memo";
import { connection } from "next/server";
import { cache } from "react";
import { getBackofficeJson, linhasAdonis, BackofficeHttpError } from "@/lib/backoffice-http";
import { resolveAcquirerByCodigo } from "@/lib/acquirers";
import { ehBandeiraBacen, sqlBandeiraBacen } from "@/lib/bandeiras-bacen";
import { query, queryAuth, DbUnavailableError } from "@/lib/db";
import { janelaCivil, janelaEdi, type Periodo } from "@/lib/periodo";
import { rotuloSituacao } from "@/lib/situacao-edi";
import { listarSubadquirentes, type Subadquirente } from "@/lib/subadquirentes";
import { vendasLocal, type FiltroVendasLocal } from "@/lib/local/leitura";

export type FiltroVendas = {
  periodo: Periodo;
  customerId?: number;
  codigoAdquirente?: string;
  bandeira?: string;
};

export type OpcaoFiltro = {
  id: string;
  nome: string;
};

export type LinhaVenda = {
  id: number;
  nome: string;
  vendas: number;
  conciliadas: number;
  percentual: number;
  valor: number;
  valorConciliado: number;
};

export type ConsolidadoVendas = {
  subadquirentes: number;
  vendas: number;
  conciliadas: number;
  percentual: number;
  valor: number;
  valorConciliado: number;
};

export type VendaNaoConciliada = {
  id: number;
  nsu: string;
  autorizacao: string;
  codigoAdquirente: string;
  nomeAdquirente: string;
  bandeira: string;
  dataVenda: string;
  valor: number;
  motivo: string;
};

function n(valor: unknown): number {
  const x = Number(valor);
  return Number.isFinite(x) ? x : 0;
}

function texto(valor: unknown): string {
  return valor == null ? "" : String(valor).trim();
}

function codigoMysql(erro: unknown): string {
  const cause = erro instanceof DbUnavailableError ? erro.cause : erro;
  if (cause && typeof cause === "object" && "code" in cause) {
    return String((cause as { code?: string }).code ?? "");
  }
  return "";
}

async function listarBandeirasInterno(): Promise<OpcaoFiltro[]> {
  try {
    const json = await getBackofficeJson("/api/v3/bandeiras", new URLSearchParams({ agruparPorBandeira: "0" }));
    const nomes = new Set<string>();
    for (const row of linhasAdonis(json)) {
      const nome = texto(row.bandeira ?? row.card_brand ?? row.nome);
      if (nome) nomes.add(nome);
    }
    if (nomes.size) {
      return [...nomes]
        .filter(ehBandeiraBacen)
        .sort((a, b) => a.localeCompare(b, "pt-BR"))
        .map((nome) => ({ id: nome, nome }));
    }
  } catch (erro) {
    if (!(erro instanceof BackofficeHttpError)) throw erro;
  }

  try {
    const rows = await query<{ bandeira: string }>(
      `SELECT DISTINCT bandeira
       FROM brands
       WHERE deleted_at IS NULL
         AND bandeira IS NOT NULL
         AND bandeira != ''
       ORDER BY bandeira ASC`,
      [],
    );
    return rows.filter((r) => ehBandeiraBacen(r.bandeira)).map((r) => ({ id: r.bandeira, nome: r.bandeira }));
  } catch (erro) {
    if (codigoMysql(erro) === "ER_BAD_FIELD_ERROR" || codigoMysql(erro) === "ER_NO_SUCH_TABLE") return [];
    throw erro;
  }
}

async function listarAdquirentesParametroInterno(): Promise<OpcaoFiltro[]> {
  try {
    const json = await getBackofficeJson(
      "/api/v3/parametros/adquirentes",
      new URLSearchParams({ limit: "100" }),
    );
    const mapa = new Map<string, string>();
    for (const row of linhasAdonis(json)) {
      const id = texto(row.codigoAdquirente ?? row.acquirer_id ?? row.codigo);
      const nome = texto(row.nome ?? row.label ?? row.nome_integracao) || id;
      if (id) mapa.set(id, nome);
    }
    if (mapa.size) {
      return [...mapa.entries()]
        .map(([id, nome]) => ({ id, nome }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    }
  } catch (erro) {
    if (!(erro instanceof BackofficeHttpError)) throw erro;
  }

  try {
    const rows = await query<{ code: string | number; label: string | null }>(
      `SELECT code, label
       FROM acquirer_list
       WHERE deleted_at IS NULL
       ORDER BY label ASC`,
      [],
    );
    return rows.map((r) => ({
      id: String(r.code),
      nome: r.label?.trim() || String(r.code),
    }));
  } catch (erro) {
    if (codigoMysql(erro) === "ER_BAD_FIELD_ERROR" || codigoMysql(erro) === "ER_NO_SUCH_TABLE") return [];
    throw erro;
  }
}

type AggRow = {
  customers_id: number;
  vendas: number | string;
  conciliadas: number | string;
  valor: number | string;
  valor_conciliado: number | string;
};

function janela(filtro: FiltroVendas) {
  return janelaCivil(filtro.periodo);
}

function filtroTransacoes(filtro: FiltroVendas, customerIds: number[]) {
  const { inicio, fim } = janela(filtro);
  const condicoes = [
    "t.status = 'APPR'",
    "t.distributor_id IS NULL",
    "t.start_date >= ?",
    "t.start_date <= ?",
    sqlBandeiraBacen("t.card_brand"),
  ];
  const params: unknown[] = [inicio, fim];

  if (filtro.customerId) {
    condicoes.push("t.customers_id = ?");
    params.push(filtro.customerId);
  } else {
    condicoes.push("t.customers_id IN (?)");
    params.push(customerIds);
  }
  if (filtro.codigoAdquirente) {
    condicoes.push("t.acquirer_id = ?");
    params.push(filtro.codigoAdquirente);
  }
  if (filtro.bandeira) {
    condicoes.push("t.card_brand = ?");
    params.push(filtro.bandeira);
  }
  return { where: condicoes.join(" AND "), params };
}

const SQL_TOTAIS = `COUNT(*) AS vendas,
       SUM(CASE WHEN IFNULL(t.resolucao_adquirente, 0) = 1 THEN 1 ELSE 0 END) AS conciliadas,
       SUM(IFNULL(t.amount, 0)) AS valor,
       SUM(CASE WHEN IFNULL(t.resolucao_adquirente, 0) = 1 THEN IFNULL(t.amount, 0) ELSE 0 END) AS valor_conciliado`;

/** Mesmo filtro, para o resumo diário do banco local (cobre os últimos 31 dias). */
function filtroLocal(filtro: FiltroVendas, customerIds: number[]): FiltroVendasLocal {
  return {
    de: filtro.periodo.de,
    ate: filtro.periodo.ate,
    customerIds: filtro.customerId ? [filtro.customerId] : customerIds,
    codigoAdquirente: filtro.codigoAdquirente ? String(filtro.codigoAdquirente) : undefined,
    bandeira: filtro.bandeira || undefined,
  };
}

async function agregarNoReplica(filtro: FiltroVendas, customerIds: number[]): Promise<AggRow[]> {
  if (!filtro.customerId && customerIds.length === 0) return [];
  const local = await vendasLocal(filtroLocal(filtro, customerIds), "cliente");
  if (local) return local.map(({ chave, ...r }) => ({ customers_id: Number(chave), ...r }));
  const { where, params } = filtroTransacoes(filtro, customerIds);
  return query<AggRow>(
    `SELECT t.customers_id, ${SQL_TOTAIS}
     FROM transactions t
     WHERE ${where}
     GROUP BY t.customers_id`,
    params,
  );
}

export type TotalVendas = { chave: string; vendas: number; conciliadas: number; percentual: number; valor: number };

async function agregarPor(
  filtro: FiltroVendas,
  customerIds: number[],
  coluna: "DATE_FORMAT(t.start_date, '%Y-%m-%d')" | "t.card_brand",
): Promise<TotalVendas[]> {
  if (!filtro.customerId && customerIds.length === 0) return [];
  const { where, params } = filtroTransacoes(filtro, customerIds);
  const rows = (await vendasLocal(filtroLocal(filtro, customerIds), coluna === "t.card_brand" ? "bandeira" : "dia")) ?? await query<{ chave: string } & Omit<AggRow, "customers_id">>(
    `SELECT ${coluna} AS chave, ${SQL_TOTAIS}
     FROM transactions t
     WHERE ${where}
     GROUP BY ${coluna}`,
    params,
  );
  return rows.map((r) => {
    const vendas = n(r.vendas);
    const conciliadas = n(r.conciliadas);
    return { chave: String(r.chave ?? ""), vendas, conciliadas, percentual: percentual(conciliadas, vendas), valor: n(r.valor) };
  });
}

async function listarNaoConciliadasInterno(filtro: FiltroVendas): Promise<VendaNaoConciliada[]> {
  if (!filtro.customerId) return [];

  const { inicio, fim } = janela(filtro);
  const condicoes = [
    "t.status = 'APPR'",
    "t.distributor_id IS NULL",
    "t.customers_id = ?",
    "t.start_date >= ?",
    "t.start_date <= ?",
    "IFNULL(t.resolucao_adquirente, 0) = 0",
    sqlBandeiraBacen("t.card_brand"),
  ];
  const params: unknown[] = [filtro.customerId, inicio, fim];

  if (filtro.codigoAdquirente) {
    condicoes.push("t.acquirer_id = ?");
    params.push(filtro.codigoAdquirente);
  }
  if (filtro.bandeira) {
    condicoes.push("t.card_brand = ?");
    params.push(filtro.bandeira);
  }

  type RowPendente = {
    id: number;
    nsu: string | null;
    authorization_code: string | null;
    acquirer_id: string | number | null;
    acquirer_name: string | null;
    card_brand: string | null;
    start_date: string | null;
    amount: number | string | null;
    resolution_message?: string | null;
  };

  let rows: RowPendente[];
  try {
    rows = await query<RowPendente>(
      `SELECT t.id, t.nsu, t.authorization_code, t.acquirer_id, t.acquirer_name, t.card_brand, t.start_date, t.amount,
              t.resolution_message
       FROM transactions t
       WHERE ${condicoes.join(" AND ")}
       ORDER BY t.amount DESC
       LIMIT 200`,
      params,
    );
  } catch (erro) {
    if (codigoMysql(erro) !== "ER_BAD_FIELD_ERROR") throw erro;
    rows = await query<RowPendente>(
      `SELECT t.id, t.nsu, t.authorization_code, t.acquirer_id, t.acquirer_name, t.card_brand, t.start_date, t.amount
       FROM transactions t
       WHERE ${condicoes.join(" AND ")}
       ORDER BY t.amount DESC
       LIMIT 200`,
      params,
    );
  }

  const arquivos = await arquivosEdiDoCliente(filtro.customerId, filtro.periodo);

  return rows.map((r) => {
    const nsu = texto(r.nsu);
    const autorizacao = texto(r.authorization_code);
    const codigoAdquirente = texto(r.acquirer_id);
    return {
      id: n(r.id),
      nsu,
      autorizacao,
      codigoAdquirente,
      nomeAdquirente: texto(r.acquirer_name),
      bandeira: texto(r.card_brand),
      dataVenda: texto(r.start_date),
      valor: n(r.amount),
      motivo: motivoNaoConciliada({
        nsu,
        autorizacao,
        codigoAdquirente,
        resolutionMessage: texto(r.resolution_message),
        arquivos,
      }),
    };
  });
}

type ArquivoEdiDia = {
  referencia: string;
  situacao: string;
  processado: number;
  qtd: number;
};

function prefixosEdi(codigo: string): string[] {
  if (codigo === "18") return ["EDI_PAGBANK", "EDI_PAGSEGURO"];
  const acq = resolveAcquirerByCodigo(codigo);
  return acq ? [acq.referencia] : [];
}

async function arquivosEdiDoCliente(customerId: number, periodo: Periodo): Promise<ArquivoEdiDia[]> {
  const { inicio, fim } = janelaEdi(periodo);
  try {
    return (
      await queryAuth<ArquivoEdiDia>(
        `SELECT referencia, IFNULL(situacao, '') AS situacao, IFNULL(processado, 0) AS processado, COUNT(*) AS qtd
         FROM arquivos
         WHERE customers_id = ?
           AND deleted_at IS NULL
           AND LEFT(referencia, 4) = 'EDI_'
           AND created_at >= ?
           AND created_at <= ?
         GROUP BY referencia, situacao, processado`,
        [customerId, inicio, fim],
      )
    ).map((r) => ({
      referencia: texto(r.referencia),
      situacao: texto(r.situacao),
      processado: n(r.processado),
      qtd: n(r.qtd),
    }));
  } catch {
    return [];
  }
}

function motivoNaoConciliada({
  nsu,
  autorizacao,
  codigoAdquirente,
  resolutionMessage,
  arquivos,
}: {
  nsu: string;
  autorizacao: string;
  codigoAdquirente: string;
  resolutionMessage: string;
  arquivos: ArquivoEdiDia[];
}): string {
  if (resolutionMessage) {
    return resolutionMessage.length > 90 ? `${resolutionMessage.slice(0, 87)}…` : resolutionMessage;
  }
  if (!codigoAdquirente) return "Sem adquirente";

  const prefixos = prefixosEdi(codigoAdquirente);
  const doAcq = prefixos.length
    ? arquivos.filter((a) => prefixos.some((p) => a.referencia.startsWith(p)))
    : [];
  const uteis = doAcq.filter((a) => a.situacao.toLowerCase() !== "file_empty");
  const total = uteis.reduce((s, a) => s + a.qtd, 0);
  if (!total) return "EDI não recebido";

  const concluidos = uteis.filter((a) => a.processado === 1).reduce((s, a) => s + a.qtd, 0);
  const processando = uteis.filter((a) => a.processado === 2 || a.processado === 3).reduce((s, a) => s + a.qtd, 0);
  const erro = uteis.find((a) => a.processado === 4);

  if (concluidos === 0 && processando > 0) return "EDI em processamento";
  if (concluidos === 0 && erro) return rotuloSituacao(erro.situacao) || "Falha no EDI";
  if (!nsu && !autorizacao) return "Sem NSU/autorização";
  return "Não encontrada no EDI";
}

function percentual(conciliadas: number, vendas: number): number {
  if (!vendas) return 0;
  return Math.round((conciliadas / vendas) * 100);
}

function consolidar(linhas: LinhaVenda[]): ConsolidadoVendas {
  const vendas = linhas.reduce((s, l) => s + l.vendas, 0);
  const conciliadas = linhas.reduce((s, l) => s + l.conciliadas, 0);
  return {
    subadquirentes: linhas.length,
    vendas,
    conciliadas,
    percentual: percentual(conciliadas, vendas),
    valor: linhas.reduce((s, l) => s + l.valor, 0),
    valorConciliado: linhas.reduce((s, l) => s + l.valorConciliado, 0),
  };
}

async function montarVendasInterno(filtro: FiltroVendas) {

  const subs = await listarSubadquirentes();
  const ids = filtro.customerId ? [filtro.customerId] : subs.map((s) => s.id);
  const [agg, porDia, porBandeira] = await Promise.all([
    agregarNoReplica(filtro, ids),
    agregarPor(filtro, ids, "DATE_FORMAT(t.start_date, '%Y-%m-%d')"),
    agregarPor(filtro, ids, "t.card_brand"),
  ]);
  const porId = new Map(agg.map((r) => [Number(r.customers_id), r]));
  const nomes = new Map(subs.map((s) => [s.id, s]));

  const linhas: LinhaVenda[] = ids.map((id) => {
    const row = porId.get(id);
    const vendas = n(row?.vendas);
    const conciliadas = n(row?.conciliadas);
    const cadastro = nomes.get(id);
    return {
      id,
      nome: cadastro?.nome || `Cliente ${id}`,
      vendas,
      conciliadas,
      percentual: percentual(conciliadas, vendas),
      valor: n(row?.valor),
      valorConciliado: n(row?.valor_conciliado),
    };
  });

  linhas.sort((a, b) => a.percentual - b.percentual || b.vendas - a.vendas || a.nome.localeCompare(b.nome, "pt-BR"));

  return {
    linhas,
    consolidado: consolidar(linhas),
    subadquirentes: subs,
    porDia: porDia.sort((x, y) => x.chave.localeCompare(y.chave)),
    porBandeira: porBandeira.sort((x, y) => y.valor - x.valor),
  };
}

const listarBandeirasMemo = memoTtl(600000, () => "bandeiras", listarBandeirasInterno, { nome: "Catálogo de bandeiras" });
export const listarBandeiras = cache(async () => {
  await connection();
  return listarBandeirasMemo();
});

const listarAdquirentesParametroMemo = memoTtl(600000, () => "adquirentes", listarAdquirentesParametroInterno, { nome: "Catálogo de adquirentes" });
export const listarAdquirentesParametro = cache(async () => {
  await connection();
  return listarAdquirentesParametroMemo();
});

const listarNaoConciliadasMemo = memoTtl(300_000, (filtro: FiltroVendas) => JSON.stringify(filtro), listarNaoConciliadasInterno, { nome: "Vendas não conciliadas" });
export const listarNaoConciliadas = cache(async (filtro: FiltroVendas) => {
  await connection();
  return listarNaoConciliadasMemo(filtro);
});

const montarVendasMemo = memoTtl(300_000, (filtro: FiltroVendas) => JSON.stringify(filtro), montarVendasInterno, { nome: "Vendas" });
export const montarVendas = cache(async (filtro: FiltroVendas) => {
  await connection();
  return montarVendasMemo(filtro);
});

export { brl } from "@/lib/format";
