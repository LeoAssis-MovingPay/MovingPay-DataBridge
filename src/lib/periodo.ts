import { diaBr } from "@/lib/format";

/**
 * Recorte de datas do console. Tudo no EDI e apurado dia a dia — esperado,
 * janela de chegada e SLA — entao um periodo e a soma dos dias, nunca uma
 * janela unica esticada.
 *
 * Sem modulo de servidor aqui: os filtros do cliente tambem importam isto.
 */
export type Periodo = { de: string; ate: string };

/** Teto por consulta: o replica e compartilhado com producao. */
export const MAX_DIAS = 31;

const FORMATO = /^\d{4}-\d{2}-\d{2}$/;

type Param = string | string[] | undefined;

/** Data de hoje no fuso de operacao da MovingPay, no formato YYYY-MM-DD. */
export function hojeSaoPaulo(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

/** Hora atual em America/Sao_Paulo, no formato HH:mm. */
export function horaSaoPaulo(agora = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(agora);
  const hora = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minuto = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hora.padStart(2, "0")}:${minuto.padStart(2, "0")}`;
}

export function somarDias(dia: string, delta: number): string {
  const [ano, mes, d] = dia.split("-").map(Number);
  const base = new Date(Date.UTC(ano, mes - 1, d));
  base.setUTCDate(base.getUTCDate() + delta);
  return base.toISOString().slice(0, 10);
}

/** D-1 em America/Sao_Paulo — a data de referencia da TaskVerificarEdi. */
export function diaAnteriorSaoPaulo(): string {
  return somarDias(hojeSaoPaulo(), -1);
}

export function umDia(dia: string): Periodo {
  return { de: dia, ate: dia };
}

export function ehDiaUnico(periodo: Periodo): boolean {
  return periodo.de === periodo.ate;
}

export function diasDoPeriodo(periodo: Periodo): string[] {
  const dias: string[] = [];
  for (let dia = periodo.de; dia <= periodo.ate; dia = somarDias(dia, 1)) dias.push(dia);
  return dias;
}

export function totalDeDias(periodo: Periodo): number {
  return diasDoPeriodo(periodo).length;
}

function dataValida(valor: Param): string | undefined {
  return typeof valor === "string" && FORMATO.test(valor) ? valor : undefined;
}

/** Inverte quando vem trocado e corta no teto de dias. */
export function normalizarPeriodo(de: string, ate: string): Periodo {
  const [inicio, fim] = de <= ate ? [de, ate] : [ate, de];
  const teto = somarDias(inicio, MAX_DIAS - 1);
  return { de: inicio, ate: fim > teto ? teto : fim };
}

/** `de`/`ate` sao os parametros atuais; `data` segue valendo para os links antigos. */
export function lerPeriodo(params: Record<string, Param>): Periodo {
  const legado = dataValida(params.data);
  const de = dataValida(params.de) ?? legado ?? diaAnteriorSaoPaulo();
  const ate = dataValida(params.ate) ?? legado ?? de;
  return normalizarPeriodo(de, ate);
}

/** Janela civil, para o que e apurado por data de criacao do arquivo. */
export function janelaCivil(periodo: Periodo) {
  return { inicio: `${periodo.de} 00:00:00`, fim: `${periodo.ate} 23:59:59` };
}

/** Janela da TaskVerificarEdi: D 03:00 → D+1 02:59, esticada pelo periodo. */
export function janelaEdi(periodo: Periodo) {
  return { inicio: `${periodo.de} 03:00:00`, fim: `${somarDias(periodo.ate, 1)} 02:59:59` };
}

/** Dia de referencia de um arquivo, ja que a janela do EDI abre as 03:00. */
export function sqlDiaRef(coluna = "created_at"): string {
  return `DATE_FORMAT(DATE_SUB(${coluna}, INTERVAL 3 HOUR), '%Y-%m-%d')`;
}

type Extra = Record<string, string | number | undefined>;

/** Query string com o periodo, para todo link interno nao perder o recorte. */
export function comPeriodo(base: string, periodo: Periodo, extra?: Extra, hash?: string): string {
  const q = new URLSearchParams({ de: periodo.de, ate: periodo.ate });
  for (const [chave, valor] of Object.entries(extra ?? {})) {
    if (valor !== undefined && valor !== "") q.set(chave, String(valor));
  }
  return `${base}?${q.toString()}${hash ? `#${hash}` : ""}`;
}

/** Recorte atual como query string, para a navegacao nao trocar o filtro escolhido. */
export function recorteDaUrl(search: URLSearchParams): string {
  const de = search.get("de") ?? search.get("data") ?? "";
  const ate = search.get("ate") ?? search.get("data") ?? de;
  if (!FORMATO.test(de) || !FORMATO.test(ate)) return "";
  return `?${new URLSearchParams({ de, ate }).toString()}`;
}

export function rotuloPeriodo(periodo: Periodo): string {
  if (ehDiaUnico(periodo)) return diaBr(periodo.de);
  const dias = totalDeDias(periodo);
  return `${diaBr(periodo.de)} → ${diaBr(periodo.ate)} · ${dias} dias`;
}
