/**
 * Log em memória do DataBridge (tela /monitoramento).
 * Guarda os últimos eventos e as últimas latências de cada serviço. Some quando o container reinicia:
 * para histórico longo, use `docker logs` (tudo que entra aqui também sai no console).
 */

export type NivelLog = "erro" | "aviso" | "info" | "ok";

export type EventoLog = {
  id: number;
  em: string;
  nivel: NivelLog;
  origem: string;
  mensagem: string;
  ms?: number;
};

type Estado = {
  seq: number;
  eventos: EventoLog[];
  latencias: Record<string, { em: string; ms: number | null }[]>;
};

const MAX_EVENTOS = 500;
const MAX_AMOSTRAS = 30;

const g = globalThis as unknown as { __databridgeRegistro?: Estado };
const estado: Estado = (g.__databridgeRegistro ??= { seq: 0, eventos: [], latencias: {} });

export function registrar(nivel: NivelLog, origem: string, mensagem: string, ms?: number): void {
  const evento: EventoLog = {
    id: ++estado.seq,
    em: new Date().toISOString(),
    nivel,
    origem,
    mensagem: mensagem.slice(0, 600),
    ms: ms == null ? undefined : Math.round(ms),
  };
  estado.eventos.unshift(evento);
  if (estado.eventos.length > MAX_EVENTOS) estado.eventos.length = MAX_EVENTOS;

  const linha = `[databridge] ${nivel.toUpperCase()} ${origem}: ${evento.mensagem}${evento.ms != null ? ` (${evento.ms} ms)` : ""}`;
  if (nivel === "erro") console.error(linha);
  else if (nivel === "aviso") console.warn(linha);
  else console.log(linha);
}

export function eventos(limite = 200): EventoLog[] {
  return estado.eventos.slice(0, limite);
}

/** Uma amostra por checagem; `null` = a checagem falhou. */
export function amostrar(servico: string, ms: number | null): void {
  const lista = (estado.latencias[servico] ??= []);
  lista.push({ em: new Date().toISOString(), ms: ms == null ? null : Math.round(ms) });
  if (lista.length > MAX_AMOSTRAS) lista.splice(0, lista.length - MAX_AMOSTRAS);
}

export function amostras(servico: string): { em: string; ms: number | null }[] {
  return [...(estado.latencias[servico] ?? [])];
}

export function mensagemDeErro(erro: unknown): string {
  if (erro && typeof erro === "object") {
    const e = erro as { code?: unknown; message?: unknown; cause?: unknown };
    if (e.cause && e.cause !== erro && typeof e.cause === "object") return mensagemDeErro(e.cause);
    const codigo = typeof e.code === "string" ? e.code : "";
    const msg = typeof e.message === "string" ? e.message : "";
    if (codigo && msg && !msg.includes(codigo)) return `${codigo}: ${msg}`;
    if (msg) return msg;
    if (codigo) return codigo;
  }
  return String(erro);
}
