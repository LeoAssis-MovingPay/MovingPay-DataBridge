import { connection } from "next/server";
import { cache } from "react";
import { getBackofficeJson, linhasAdonis, BackofficeHttpError } from "@/lib/backoffice-http";
import { query, DbUnavailableError } from "@/lib/db";
import { listarSubadquirentes, type Subadquirente } from "@/lib/subadquirentes";

export type FiltroVendas = {
  dia: string;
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

export const listarBandeiras = cache(async (): Promise<OpcaoFiltro[]> => {
  await connection();
  try {
    const json = await getBackofficeJson("/api/v3/bandeiras", new URLSearchParams({ agruparPorBandeira: "0" }));
    const nomes = new Set<string>();
    for (const row of linhasAdonis(json)) {
      const nome = texto(row.bandeira ?? row.card_brand ?? row.nome);
      if (nome) nomes.add(nome);
    }
    if (nomes.size) return [...nomes].sort((a, b) => a.localeCompare(b, "pt-BR")).map((nome) => ({ id: nome, nome }));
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
    return rows.map((r) => ({ id: r.bandeira, nome: r.bandeira }));
  } catch (erro) {
    if (codigoMysql(erro) === "ER_BAD_FIELD_ERROR" || codigoMysql(erro) === "ER_NO_SUCH_TABLE") return [];
    throw erro;
  }
});

export const listarAdquirentesParametro = cache(async (): Promise<OpcaoFiltro[]> => {
  await connection();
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
});

type AggRow = {
  customers_id: number;
  vendas: number | string;
  conciliadas: number | string;
  valor: number | string;
  valor_conciliado: number | string;
};

function janela(filtro: FiltroVendas) {
  return { inicio: `${filtro.dia} 00:00:00`, fim: `${filtro.dia} 23:59:59` };
}

async function agregarNoReplica(filtro: FiltroVendas, customerIds: number[]): Promise<AggRow[]> {
  if (!filtro.customerId && customerIds.length === 0) return [];

  const { inicio, fim } = janela(filtro);
  const condicoes = [
    "t.status = 'APPR'",
    "t.distributor_id IS NULL",
    "t.start_date >= ?",
    "t.start_date <= ?",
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

  return query<AggRow>(
    `SELECT
       t.customers_id,
       COUNT(*) AS vendas,
       SUM(CASE WHEN IFNULL(t.resolucao_adquirente, 0) = 1 THEN 1 ELSE 0 END) AS conciliadas,
       SUM(IFNULL(t.amount, 0)) AS valor,
       SUM(CASE WHEN IFNULL(t.resolucao_adquirente, 0) = 1 THEN IFNULL(t.amount, 0) ELSE 0 END) AS valor_conciliado
     FROM transactions t
     WHERE ${condicoes.join(" AND ")}
     GROUP BY t.customers_id`,
    params,
  );
}

export const listarNaoConciliadas = cache(async (filtro: FiltroVendas): Promise<VendaNaoConciliada[]> => {
  await connection();
  if (!filtro.customerId) return [];

  const { inicio, fim } = janela(filtro);
  const condicoes = [
    "t.status = 'APPR'",
    "t.distributor_id IS NULL",
    "t.customers_id = ?",
    "t.start_date >= ?",
    "t.start_date <= ?",
    "IFNULL(t.resolucao_adquirente, 0) = 0",
    "t.card_brand != 'PIX'",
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

  const rows = await query<{
    id: number;
    nsu: string | null;
    authorization_code: string | null;
    acquirer_id: string | number | null;
    acquirer_name: string | null;
    card_brand: string | null;
    start_date: string | null;
    amount: number | string | null;
  }>(
    `SELECT t.id, t.nsu, t.authorization_code, t.acquirer_id, t.acquirer_name, t.card_brand, t.start_date, t.amount
     FROM transactions t
     WHERE ${condicoes.join(" AND ")}
     ORDER BY t.amount DESC
     LIMIT 200`,
    params,
  );

  return rows.map((r) => ({
    id: n(r.id),
    nsu: texto(r.nsu),
    autorizacao: texto(r.authorization_code),
    codigoAdquirente: texto(r.acquirer_id),
    nomeAdquirente: texto(r.acquirer_name),
    bandeira: texto(r.card_brand),
    dataVenda: texto(r.start_date),
    valor: n(r.amount),
  }));
});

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

export const montarVendas = cache(async (filtro: FiltroVendas) => {
  await connection();

  const subs = await listarSubadquirentes();
  const ids = filtro.customerId ? [filtro.customerId] : subs.map((s) => s.id);
  const agg = await agregarNoReplica(filtro, ids);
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
  };
});

export { brl } from "@/lib/format";
