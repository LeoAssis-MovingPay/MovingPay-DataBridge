import { connection } from "next/server";
import { BackofficeHttpError, putBackofficeJson } from "@/lib/backoffice-http";
import { invalidarCacheDashboard } from "@/lib/dashboard-edi";
import { queryAuth } from "@/lib/db";
import { janelaCivil, type Periodo } from "@/lib/periodo";

/**
 * Oficial: PUT /api/v3/arquivos/reprocessar { id }
 * (Suporte, Arquivos.Reprocessar). Um arquivo por chamada.
 * A lista de candidatos continua vindo do banco; o reset e a fila
 * ficam com a API.
 */
const LIMITE = 3000;
const PARALELO = 6;

const FILTRO_ERRO = `(
  LOWER(IFNULL(a.situacao, '')) <> 'file_empty'
  AND (
    a.processado = 4
    OR LOWER(IFNULL(a.situacao, '')) = 'file_not_found'
    OR LOWER(IFNULL(a.situacao, '')) LIKE '%erro%'
    OR LOWER(IFNULL(a.situacao, '')) LIKE '%fail%'
    OR LOWER(IFNULL(a.situacao, '')) LIKE '%falha%'
  )
)`;

const janela = janelaCivil;

export type ResultadoReprocesso = {
  enviados: number;
  previstos: number;
  falhas: number;
  limiteAtingido: boolean;
  amostras: string[];
};

type Candidato = {
  id: number;
  customersId: number;
};

type RespostaReprocessar = {
  status?: number;
  message?: string;
};

export async function contarCandidatosReprocesso(periodo: Periodo, customerId?: number): Promise<number> {
  await connection();
  const { inicio, fim } = janela(periodo);
  const filtro = customerId ? "AND a.customers_id = ?" : "";
  const params = customerId ? [inicio, fim, customerId] : [inicio, fim];
  const rows = await queryAuth<{ total: number }>(
    `SELECT COUNT(*) AS total
     FROM arquivos a
     WHERE a.deleted_at IS NULL
       AND LEFT(a.referencia, 4) = 'EDI_'
       AND a.created_at >= ?
       AND a.created_at <= ?
       AND ${FILTRO_ERRO}
       ${filtro}`,
    params,
  );
  return Number(rows[0]?.total ?? 0);
}

async function candidatosDoPeriodo(
  periodo: Periodo,
  customerId: number | undefined,
  extraIds?: number[],
): Promise<Candidato[]> {
  const { inicio, fim } = janela(periodo);
  const partes = [
    "a.deleted_at IS NULL",
    "LEFT(a.referencia, 4) = 'EDI_'",
    "a.created_at >= ?",
    "a.created_at <= ?",
    FILTRO_ERRO,
  ];
  const params: unknown[] = [inicio, fim];

  if (customerId) {
    partes.push("a.customers_id = ?");
    params.push(customerId);
  }

  if (extraIds && extraIds.length) {
    partes.push("a.id IN (?)");
    params.push(extraIds);
  }

  params.push(LIMITE + 1);

  const rows = await queryAuth<{ id: number; customers_id: number }>(
    `SELECT a.id, a.customers_id
     FROM arquivos a
     WHERE ${partes.join(" AND ")}
     ORDER BY a.id
     LIMIT ?`,
    params,
  );

  return rows
    .map((r) => ({ id: Number(r.id), customersId: Number(r.customers_id) }))
    .filter((r) => Number.isInteger(r.id) && r.id > 0);
}

export async function reprocessarArquivoApi(id: number, customersId?: number): Promise<RespostaReprocessar> {
  return putBackofficeJson<RespostaReprocessar>(
    "/api/v3/arquivos/reprocessar",
    { id },
    customersId && customersId > 0 ? String(customersId) : undefined,
  );
}

async function emParalelo<T>(itens: T[], n: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  async function worker() {
    while (i < itens.length) {
      const atual = i;
      i += 1;
      await fn(itens[atual]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, () => worker()));
}

export async function reprocessarEdisEmMassa(opts: {
  periodo: Periodo;
  customerId?: number;
  ids?: number[];
}): Promise<ResultadoReprocesso> {
  await connection();

  const pedidos = (opts.ids ?? []).filter((id) => Number.isInteger(id) && id > 0);
  const lista = await candidatosDoPeriodo(opts.periodo, opts.customerId, pedidos.length ? pedidos : undefined);
  const limiteAtingido = lista.length > LIMITE;
  const lote = lista.slice(0, LIMITE);

  let enviados = 0;
  let falhas = 0;
  let parar: BackofficeHttpError | null = null;
  let pararMsg: string | null = null;
  const amostras: string[] = [];

  await emParalelo(lote, PARALELO, async (arquivo) => {
    if (parar) return;
    try {
      await reprocessarArquivoApi(arquivo.id, arquivo.customersId);
      enviados += 1;
    } catch (erro) {
      const http = erro instanceof BackofficeHttpError ? erro : null;
      if (http && (http.status === 401 || http.status === 403)) {
        parar = http;
        pararMsg = http.message;
        return;
      }
      falhas += 1;
      const msg = erro instanceof Error ? erro.message : String(erro);
      if (amostras.length < 5) amostras.push(`#${arquivo.id}: ${msg}`);
    }
  });

  if (parar && enviados === 0) throw parar;

  if (enviados === 0 && lote.length > 0) {
    throw new BackofficeHttpError(amostras[0] || "A API nao reprocessou nenhum arquivo.", 502);
  }

  if (pararMsg && amostras.length < 5) amostras.push(pararMsg);

  if (enviados > 0) invalidarCacheDashboard();

  return { enviados, previstos: lote.length, falhas: falhas + (parar ? lote.length - enviados - falhas : 0), limiteAtingido, amostras };
}
