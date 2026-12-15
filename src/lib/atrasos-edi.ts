import { resolveAcquirer } from "@/lib/acquirers";
import { DbUnavailableError, query, queryAuth } from "@/lib/db";
import { arquivosAbertosLocal } from "@/lib/local/leitura";
import { memoTtl } from "@/lib/memo";
import { horaSaoPaulo, hojeSaoPaulo, janelaEdi, somarDias, sqlDiaRef, type Periodo } from "@/lib/periodo";
import { SQL_SEM_VAZIO } from "@/lib/situacao-edi";
import type { PendenciaCliente } from "@/lib/verificar-edi";

/** Parse parado (started_at / na_fila) há mais que isso. */
export const PARSE_TRAVADO_MIN = 45;
/** Chegou e ainda não entrou na fila. */
export const FILA_PARADA_MIN = 90;

export type TipoAtraso = "faltando" | "travado" | "fila";

export type AtrasoEdi = {
  tipo: TipoAtraso;
  /** Dia de referencia do EDI, que e o que define o SLA. */
  dia: string;
  customerId: number;
  empresa: string | null;
  ediRef: string;
  arquivoId: number | null;
  arquivo: string | null;
  detalhe: string;
  horario: string | null;
  desde: string | null;
  minutos: number;
  percent: number | null;
};

export type AtrasosEdi = {
  itens: AtrasoEdi[];
  faltando: number;
  travados: number;
  porCliente: Map<number, { atrasados: number; travados: number }>;
};

export type HorariosEdi = {
  porAcquirer: Map<string, string>;
  porCliente: Map<number, string>;
};

export type ArquivoAberto = {
  id: number;
  customers_id: number;
  referencia: string | null;
  arquivo: string | null;
  processado: number | null;
  percent: number | null;
  queue: number | null;
  started_at: string | null;
  created_at: string | null;
  /** Dia a que o arquivo pertence pela janela das 03:00. */
  dia_ref: string;
};

function codigoMysql(erro: unknown): string {
  const cause = erro instanceof DbUnavailableError ? erro.cause : erro;
  if (cause && typeof cause === "object" && "code" in cause) {
    return String((cause as { code?: string }).code ?? "");
  }
  return "";
}

export function normalizarHora(valor: unknown): string {
  const s = String(valor ?? "00:00").trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return "00:00";
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

export function parseMysqlUtc(quando: string | null | undefined): Date | null {
  if (!quando) return null;
  const bruto = quando.includes("T") ? quando : quando.replace(" ", "T");
  const data = new Date(/Z$|[+-]\d{2}:\d{2}$/.test(bruto) ? bruto : `${bruto}Z`);
  return Number.isNaN(data.getTime()) ? null : data;
}

export function minutosDesde(quando: string | null | undefined, agora: Date): number {
  const data = parseMysqlUtc(quando);
  if (!data) return 0;
  return Math.max(0, Math.floor((agora.getTime() - data.getTime()) / 60_000));
}

/**
 * O gateway só começa a varrer o EDI de D em D+1, a partir de
 * `horario_inicial_processamento_edi` (America/Sao_Paulo).
 */
export function slaJaVenceu(diaArquivo: string, horario: string, agora: Date): boolean {
  const hoje = hojeSaoPaulo(agora);
  const diaColeta = somarDias(diaArquivo, 1);
  if (hoje < diaColeta) return false;
  if (hoje > diaColeta) return true;
  return horaSaoPaulo(agora) >= normalizarHora(horario);
}

function codigoDaReferencia(referencia: string): number | null {
  const acq = resolveAcquirer(referencia);
  if (!acq) return null;
  const n = Number.parseInt(acq.codigo, 10);
  return Number.isFinite(n) ? n : null;
}

export function horaDoItem(customerId: number, referencia: string, horarios: HorariosEdi): string {
  const codigo = codigoDaReferencia(referencia);
  if (codigo != null) {
    const hora = horarios.porAcquirer.get(`${customerId}|${codigo}`);
    if (hora) return hora;
  }
  return horarios.porCliente.get(customerId) ?? "00:00";
}

function minutosAposSla(diaArquivo: string, horario: string, agora: Date): number {
  const abertura = new Date(`${somarDias(diaArquivo, 1)}T${normalizarHora(horario)}:00-03:00`);
  if (Number.isNaN(abertura.getTime())) return 0;
  return Math.max(0, Math.floor((agora.getTime() - abertura.getTime()) / 60_000));
}

async function comTempo<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  const trabalho = p.catch(() => fallback);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      trabalho,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function listarHorariosInterno(customerId?: number): Promise<HorariosEdi> {
  const vazio: HorariosEdi = { porAcquirer: new Map(), porCliente: new Map() };
  try {
    const rows = await query<{
      customers_id: number;
      acquirer_id: number;
      horario_inicial_processamento_edi: string | null;
    }>(
      customerId
        ? `SELECT customers_id, acquirer_id, horario_inicial_processamento_edi
           FROM acquirers
           WHERE deleted_at IS NULL AND status = 1 AND customers_id = ?`
        : `SELECT customers_id, acquirer_id, horario_inicial_processamento_edi
           FROM acquirers
           WHERE deleted_at IS NULL AND status = 1`,
      customerId ? [customerId] : [],
    );

    const porAcquirer = new Map<string, string>();
    const porCliente = new Map<number, string>();
    for (const row of rows) {
      const cid = Number(row.customers_id);
      const aid = Number(row.acquirer_id);
      const hora = normalizarHora(row.horario_inicial_processamento_edi);
      const k = `${cid}|${aid}`;
      const atualAcq = porAcquirer.get(k);
      if (!atualAcq || hora < atualAcq) porAcquirer.set(k, hora);
      const atualCli = porCliente.get(cid);
      if (!atualCli || hora < atualCli) porCliente.set(cid, hora);
    }
    return { porAcquirer, porCliente };
  } catch (erro) {
    const code = codigoMysql(erro);
    if (code === "ER_BAD_FIELD_ERROR" || code === "ER_NO_SUCH_TABLE") return vazio;
    throw erro;
  }
}

const horariosMemo = memoTtl(300_000, (customerId?: number) => String(customerId ?? "todos"), listarHorariosInterno, { nome: "Horários de EDI" });

export function listarHorariosEdi(customerId?: number): Promise<HorariosEdi> {
  return comTempo(horariosMemo(customerId), 2500, { porAcquirer: new Map(), porCliente: new Map() });
}

async function listarArquivosAbertosInterno(periodo: Periodo, customerId?: number): Promise<ArquivoAberto[]> {
  // Mesma janela de `verificarEdiDoPeriodo`: o que conta como chegada do dia D
  // tem que ser o mesmo que a deteccao de fila enxerga.
  const { inicio, fim } = janelaEdi(periodo);
  const filtro = customerId ? "AND a.customers_id = ?" : "";
  const params = customerId ? [inicio, fim, customerId] : [inicio, fim];
  const diaRef = `${sqlDiaRef("a.created_at")} AS dia_ref`;

  const local = await arquivosAbertosLocal<ArquivoAberto>(inicio, fim, customerId);
  if (local) return local;

  try {
    return await queryAuth<ArquivoAberto>(
      `SELECT
         a.id,
         a.customers_id,
         a.referencia,
         a.arquivo,
         a.processado,
         a.percent,
         a.queue,
         a.started_at,
         a.created_at,
         ${diaRef}
       FROM arquivos a
       WHERE a.deleted_at IS NULL
         AND a.referencia LIKE 'EDI\\_%'
         AND ${SQL_SEM_VAZIO}
         AND a.created_at >= ?
         AND a.created_at <= ?
         AND IFNULL(a.processado, 0) IN (0, 2, 3)
         ${filtro}
       ORDER BY a.created_at DESC
       LIMIT 400`,
      params,
    );
  } catch (erro) {
    if (codigoMysql(erro) !== "ER_BAD_FIELD_ERROR") throw erro;
    return queryAuth<ArquivoAberto>(
      `SELECT a.id, a.customers_id, a.referencia, a.arquivo, a.processado, a.created_at, ${diaRef}
       FROM arquivos a
       WHERE a.deleted_at IS NULL
         AND a.referencia LIKE 'EDI\\_%'
         AND a.created_at >= ?
         AND a.created_at <= ?
         AND IFNULL(a.processado, 0) IN (0, 2, 3)
         ${filtro}
       ORDER BY a.created_at DESC
       LIMIT 400`,
      params,
    ).then((rows) => rows.map((r) => ({ ...r, percent: null, queue: null, started_at: null })));
  }
}

export function listarArquivosAbertos(periodo: Periodo, customerId?: number): Promise<ArquivoAberto[]> {
  return comTempo(listarArquivosAbertosInterno(periodo, customerId), 2500, []);
}

function rotuloMinutos(minutos: number): string {
  if (minutos < 1) return "agora";
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `${horas} h`;
  return `${Math.floor(horas / 24)} d`;
}

function classificarAberto(
  arquivo: ArquivoAberto,
  agora: Date,
  horarios: HorariosEdi,
  nomes: Map<number, string | null>,
): AtrasoEdi | null {
  const processado = Number(arquivo.processado ?? 0);
  const naFila = processado === 2 || processado === 3 || Number(arquivo.queue ?? 0) === 1;
  const ediRef = String(arquivo.referencia ?? "EDI");
  const cid = Number(arquivo.customers_id);
  const dia = String(arquivo.dia_ref ?? "").slice(0, 10);
  const horario = horaDoItem(cid, ediRef, horarios);
  const desde = arquivo.started_at || arquivo.created_at;
  const minutos = minutosDesde(desde, agora);
  const empresa = nomes.get(cid) ?? null;

  if (naFila) {
    if (minutos < PARSE_TRAVADO_MIN) return null;
    const pct = arquivo.percent == null ? null : Number(arquivo.percent);
    return {
      tipo: "travado",
      dia,
      customerId: cid,
      empresa,
      ediRef,
      arquivoId: Number(arquivo.id) || null,
      arquivo: arquivo.arquivo,
      detalhe: pct != null ? `parse em ${pct}% há ${rotuloMinutos(minutos)}` : `na fila há ${rotuloMinutos(minutos)}`,
      horario,
      desde,
      minutos,
      percent: pct,
    };
  }

  if (!slaJaVenceu(dia, horario, agora)) return null;
  if (minutos < FILA_PARADA_MIN) return null;

  return {
    tipo: "fila",
    dia,
    customerId: cid,
    empresa,
    ediRef,
    arquivoId: Number(arquivo.id) || null,
    arquivo: arquivo.arquivo,
    detalhe: `chegou e não entrou na fila há ${rotuloMinutos(minutos)}`,
    horario,
    desde,
    minutos,
    percent: arquivo.percent == null ? null : Number(arquivo.percent),
  };
}

function ordem(a: AtrasoEdi, b: AtrasoEdi): number {
  const peso = { travado: 0, fila: 1, faltando: 2 };
  return peso[a.tipo] - peso[b.tipo] || b.minutos - a.minutos || a.empresa?.localeCompare(b.empresa ?? "", "pt-BR") || 0;
}

export function montarAtrasosEdi(
  pendencias: PendenciaCliente[],
  horarios: HorariosEdi,
  abertos: ArquivoAberto[],
  agora = new Date(),
): AtrasosEdi {
  const nomes = new Map<number, string | null>();
  for (const pendencia of pendencias) {
    nomes.set(pendencia.customerId, pendencia.empresa);
    for (const item of pendencia.faltando) {
      const hora = horaDoItem(pendencia.customerId, item.ediRef, horarios);
      item.horario = hora;
      item.atrasado = slaJaVenceu(item.dia, hora, agora);
    }
    for (const item of pendencia.emAberto) {
      item.horario = horaDoItem(pendencia.customerId, item.ediRef, horarios);
    }
  }

  const itens: AtrasoEdi[] = [];

  for (const pendencia of pendencias) {
    for (const item of pendencia.faltando) {
      if (!item.atrasado) continue;
      const horario = item.horario ?? "00:00";
      itens.push({
        tipo: "faltando",
        dia: item.dia,
        customerId: pendencia.customerId,
        empresa: pendencia.empresa,
        ediRef: item.ediRef,
        arquivoId: null,
        arquivo: null,
        detalhe: `não chegou · esperado ${horario}`,
        horario,
        desde: item.ultimoRecebido,
        minutos: minutosAposSla(item.dia, horario, agora),
        percent: null,
      });
    }
  }

  for (const arquivo of abertos) {
    const atraso = classificarAberto(arquivo, agora, horarios, nomes);
    if (atraso) itens.push(atraso);
  }

  itens.sort(ordem);

  const porCliente = new Map<number, { atrasados: number; travados: number }>();
  let faltando = 0;
  let travados = 0;
  for (const item of itens) {
    const acc = porCliente.get(item.customerId) ?? { atrasados: 0, travados: 0 };
    if (item.tipo === "faltando") {
      acc.atrasados += 1;
      faltando += 1;
    } else {
      acc.travados += 1;
      travados += 1;
    }
    porCliente.set(item.customerId, acc);
  }

  return { itens, faltando, travados, porCliente };
}
