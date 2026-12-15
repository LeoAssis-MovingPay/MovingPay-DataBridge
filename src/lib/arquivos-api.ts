import { memoTtl } from "@/lib/memo";
import { registrar } from "@/lib/registro";
import { connection } from "next/server";
import { cache } from "react";
import { claimsParaDiagnostico, getBackofficeSessao } from "@/lib/backoffice-token";
import { DbUnavailableError, queryAuth } from "@/lib/db";
import { arquivosListaLocal } from "@/lib/local/leitura";
import { fetchComMtls, mtlsPronto } from "@/lib/mtls-fetch";
import { janelaCivil, type Periodo } from "@/lib/periodo";
import { ehArquivoVazio, SQL_SEM_VAZIO } from "@/lib/situacao-edi";

export class ArquivosApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ArquivosApiError";
  }
}

export type ArquivoApi = {
  id: number;
  customersId: number;
  empresa: string | null;
  referencia: string;
  arquivo: string;
  arquivoRetorno: string | null;
  situacao: string | null;
  processado: number | null;
  percent: number | null;
  tipoEdi: string | null;
  dataMovimento: string | null;
  createdAt: string | null;
};

type PaginaAdonis = {
  data?: Record<string, unknown>[];
  lastPage?: number;
  last_page?: number;
};

function baseUrl(): string {
  return (process.env.EDI_API_BASE_URL ?? "https://api-backoffice.movingpay.com.br").replace(/\/$/, "");
}

function customerId(claim?: string | number): string | undefined {
  const envId = process.env.EDI_API_CUSTOMER?.trim();
  if (envId) return envId;
  if (claim != null && String(claim).length) return String(claim);
  return undefined;
}

function numero(valor: unknown): number | null {
  if (valor == null || valor === "") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function texto(valor: unknown): string | null {
  if (valor == null) return null;
  const t = String(valor);
  return t.length ? t : null;
}

export function ehArquivoEdi(referencia: string, arquivo = ""): boolean {
  const ref = referencia.trim().toUpperCase();
  if (ref) return ref.startsWith("EDI_");
  return arquivo.trim().toUpperCase().startsWith("EDI_");
}

function mapear(row: Record<string, unknown>): ArquivoApi {
  return {
    id: numero(row.id) ?? 0,
    customersId: numero(row.customers_id ?? row.customersId) ?? 0,
    empresa: texto(row.razao_social ?? row.empresa),
    referencia: texto(row.referencia) ?? "",
    arquivo: texto(row.arquivo) ?? texto(row.nome) ?? "",
    arquivoRetorno: texto(row.arquivo_retorno ?? row.arquivoRetorno),
    situacao: texto(row.situacao),
    processado: numero(row.processado),
    percent: numero(row.percent),
    tipoEdi: texto(row.tipo_edi ?? row.tipoEdi),
    dataMovimento: texto(row.data_movimento ?? row.dataMovimento),
    createdAt: texto(row.created_at ?? row.createdAt),
  };
}

async function pagina(periodo: Periodo, page: number): Promise<{ linhas: ArquivoApi[]; lastPage: number }> {
  let sessao: Awaited<ReturnType<typeof getBackofficeSessao>>;
  try {
    sessao = await getBackofficeSessao();
  } catch (erro) {
    const detalhe = erro instanceof Error ? erro.message : String(erro);
    throw new ArquivosApiError(detalhe);
  }
  const customer = customerId(sessao.claims.customerId);

  const { inicio, fim } = janelaCivil(periodo);
  const query = new URLSearchParams({
    start_date: inicio,
    finish_date: fim,
    limit: process.env.EDI_API_LIMIT ?? "50",
    visualizarArquivos: "1",
    page: String(page),
  });

  const refEnv = process.env.EDI_API_REFERENCIA?.trim() ?? "";
  if (refEnv && ehArquivoEdi(refEnv)) {
    query.set("referencia", refEnv);
  } else {
    // Adonis: referencia_importacao => LIKE %valor%  (nao manda referencia vazia: isso lista relatorio/contrato)
    query.set("referencia_importacao", "EDI_");
  }

  if (!mtlsPronto()) {
    throw new ArquivosApiError(
      "O gateway api-backoffice exige mTLS. Ainda nao existe certs/client.pem (certificado assinado pelo suporte). A chave e o CSR ja estao em certs/. Cole o .pem e reinicie o next.",
      401,
    );
  }

  const url = `${baseUrl()}/api/v3/arquivos?${query.toString()}`;
  const headers: Record<string, string> = {
    Authorization: sessao.token.startsWith("Bearer ") ? sessao.token : `Bearer ${sessao.token}`,
    Accept: "application/json",
    "Cache-Control": "no-cache",
  };
  if (customer) headers.Customer = customer;

  const resposta = await fetchComMtls(url, { headers });
  const corpo = resposta.text;
  if (resposta.status < 200 || resposta.status >= 300) {
    if (resposta.status === 401) {
      throw new ArquivosApiError(
        `API 401 em GET /api/v3/arquivos. Usando o banco. ${claimsParaDiagnostico(sessao.claims)}`,
        401,
      );
    }
    throw new ArquivosApiError(`API ${resposta.status}: ${corpo.slice(0, 280)}`, resposta.status);
  }

  let json: PaginaAdonis | Record<string, unknown>[] = [];
  try {
    json = JSON.parse(corpo) as PaginaAdonis | Record<string, unknown>[];
  } catch {
    throw new ArquivosApiError("A API nao devolveu JSON valido.");
  }

  const bruto = Array.isArray(json) ? json.map(mapear) : (json.data ?? []).map(mapear);
  const linhas = bruto.filter((a) => ehArquivoEdi(a.referencia, a.arquivo));

  if (Array.isArray(json)) {
    return { linhas, lastPage: 1 };
  }

  return {
    linhas,
    lastPage: Number(json.lastPage ?? json.last_page ?? 1),
  };
}

export const listarArquivosApi = cache(async (periodo: Periodo, customerId?: number): Promise<ArquivoApi[]> => {
  await connection();

  // Primeira página diz quantas há; as outras vão em paralelo (antes era uma por vez).
  const primeira = await pagina(periodo, 1);
  const ultima = Math.min(primeira.lastPage, 20);
  const resto = ultima > 1 ? await Promise.all(Array.from({ length: ultima - 1 }, (_, i) => pagina(periodo, i + 2))) : [];
  const todos: ArquivoApi[] = [...primeira.linhas, ...resto.flatMap((l) => l.linhas)];

  return todos.filter(
    (a) =>
      ehArquivoEdi(a.referencia, a.arquivo) &&
      !ehArquivoVazio(a.situacao) &&
      (!customerId || a.customersId === customerId),
  );
});

function codigoMysql(erro: unknown): string {
  const cause = erro instanceof DbUnavailableError ? erro.cause : erro;
  if (cause && typeof cause === "object" && "code" in cause) {
    return String((cause as { code?: string }).code ?? "");
  }
  return "";
}

export const listarArquivosBanco = cache(async (periodo: Periodo, customerId?: number): Promise<ArquivoApi[]> => {
  await connection();

  const { inicio, fim } = janelaCivil(periodo);
  const limite = Number(process.env.EDI_API_LIMIT ?? 200);
  const top = Number.isFinite(limite) && limite > 0 ? limite : 200;
  const filtro = customerId ? "AND a.customers_id = ?" : "";
  const params = customerId ? [inicio, fim, customerId, top] : [inicio, fim, top];

  const local = await arquivosListaLocal(inicio, fim, top, customerId);
  if (local) return local.map(mapear).filter((a) => ehArquivoEdi(a.referencia, a.arquivo) && !ehArquivoVazio(a.situacao));

  try {
    const rows = await queryAuth<Record<string, unknown>>(
      `SELECT a.id, a.customers_id, e.razao_social, a.referencia, a.arquivo, a.nome, a.arquivo_retorno, a.situacao, a.processado, a.percent, a.tipo_edi, a.data_movimento, a.created_at
       FROM arquivos a
       LEFT JOIN empresas e ON e.id = a.customers_id
       WHERE a.deleted_at IS NULL
         AND LEFT(a.referencia, 4) = 'EDI_'
         AND ${SQL_SEM_VAZIO}
         AND a.created_at >= ?
         AND a.created_at <= ?
         ${filtro}
       ORDER BY a.id DESC
       LIMIT ?`,
      params,
    );
    return rows.map(mapear).filter((a) => ehArquivoEdi(a.referencia, a.arquivo) && !ehArquivoVazio(a.situacao));
  } catch (erro) {
    if (codigoMysql(erro) !== "ER_BAD_FIELD_ERROR") throw erro;
    const simples = customerId ? "AND customers_id = ?" : "";
    const simplesParams = customerId ? [inicio, fim, customerId, top] : [inicio, fim, top];
    const rows = await queryAuth<Record<string, unknown>>(
      `SELECT customers_id, referencia, created_at
       FROM arquivos
       WHERE deleted_at IS NULL
         AND LEFT(referencia, 4) = 'EDI_'
         AND created_at >= ?
         AND created_at <= ?
         ${simples}
       ORDER BY created_at DESC
       LIMIT ?`,
      simplesParams,
    );
    return rows.map(mapear).filter((a) => ehArquivoEdi(a.referencia, a.arquivo) && !ehArquivoVazio(a.situacao));
  }
});

let api401Ate = 0;

type ResultadoArquivos = { arquivos: ArquivoApi[]; doBanco: boolean; erroApi: ArquivosApiError | null };

const arquivosMemo = memoTtl(
  180_000,
  (periodo: Periodo, customerId?: number) => `${periodo.de}:${periodo.ate}:${customerId ?? "todos"}`,
  listarArquivosDoPeriodoInterno,
  { nome: "Lista de arquivos" },
);

export async function listarArquivosDoPeriodo(periodo: Periodo, customerId?: number): Promise<ResultadoArquivos> {
  return arquivosMemo(periodo, customerId);
}

async function listarArquivosDoPeriodoInterno(periodo: Periodo, customerId?: number): Promise<ResultadoArquivos> {
  if (Date.now() < api401Ate) {
    return { arquivos: await listarArquivosBanco(periodo, customerId), doBanco: true, erroApi: null };
  }

  try {
    return { arquivos: await listarArquivosApi(periodo, customerId), doBanco: false, erroApi: null };
  } catch (erro) {
    if (!(erro instanceof ArquivosApiError)) throw erro;
    if (erro.status === 401) api401Ate = Date.now() + 10 * 60_000;
    registrar(
      "aviso",
      "api-backoffice",
      `GET /api/v3/arquivos falhou, usando clientes.arquivos${erro.status === 401 ? " (nova tentativa em 10 min)" : ""}: ${erro.message.slice(0, 200)}`,
    );
    return { arquivos: await listarArquivosBanco(periodo, customerId), doBanco: true, erroApi: erro };
  }
}
