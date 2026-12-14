import { mensagemDeErro, registrar } from "@/lib/registro";

/**
 * Envio pelo app do Slack para uma conversa em grupo (DM com várias pessoas), sem precisar criar canal.
 * .env:
 *   SLACK_BOT_TOKEN=xoxb-...            (escopos: chat:write, mpim:write, im:write)
 *   SLACK_USUARIOS=U01ABC,U02DEF         quem recebe (IDs de membro do Slack)
 *   SLACK_PLANTAO=U01ABC                 quem é mencionado nos críticos (opcional)
 */

export type StatusSlack = {
  configurado: boolean;
  destinatarios: number;
  plantao: number;
  ultimoEnvio: { em: string; ok: boolean; erro?: string } | null;
};

type Global = { __databridgeSlack?: { canal?: string; ultimo: StatusSlack["ultimoEnvio"] } };
const g = globalThis as unknown as Global;
const estado = (g.__databridgeSlack ??= { ultimo: null });

function lista(v: string | undefined): string[] {
  return (v ?? "")
    .split(/[,\s;]+/)
    .map((x) => x.trim())
    .filter((x) => /^[UW][A-Z0-9]{6,}$/.test(x));
}

function token() {
  return (process.env.SLACK_BOT_TOKEN ?? "").replace(/^["']|["']$/g, "").trim();
}

export function plantao(): string[] {
  return lista(process.env.SLACK_PLANTAO);
}

export function statusSlack(): StatusSlack {
  const usuarios = lista(process.env.SLACK_USUARIOS);
  return {
    configurado: Boolean(token() && usuarios.length),
    destinatarios: usuarios.length,
    plantao: plantao().length,
    ultimoEnvio: estado.ultimo,
  };
}

async function api<T>(metodo: string, corpo: Record<string, unknown>): Promise<T & { ok: boolean; error?: string }> {
  const r = await fetch(`https://slack.com/api/${metodo}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await r.json()) as T & { ok: boolean; error?: string };
  if (!json.ok) throw new Error(`Slack ${metodo}: ${json.error ?? r.status}`);
  return json;
}

async function conversa(): Promise<string> {
  if (estado.canal) return estado.canal;
  const usuarios = lista(process.env.SLACK_USUARIOS);
  if (!token() || !usuarios.length) throw new Error("Slack não configurado (SLACK_BOT_TOKEN e SLACK_USUARIOS no .env)");
  const r = await api<{ channel: { id: string } }>("conversations.open", { users: usuarios.join(",") });
  estado.canal = r.channel.id;
  return estado.canal;
}

export type Mensagem = { texto: string; blocos?: unknown[]; thread?: string };

/** Publica na conversa do grupo. Devolve o `ts` (para responder na thread depois). */
export async function enviarSlack(msg: Mensagem): Promise<string> {
  try {
    const canal = await conversa();
    const r = await api<{ ts: string }>("chat.postMessage", {
      channel: canal,
      text: msg.texto,
      blocks: msg.blocos,
      thread_ts: msg.thread,
      unfurl_links: false,
      unfurl_media: false,
    });
    estado.ultimo = { em: new Date().toISOString(), ok: true };
    return r.ts;
  } catch (erro) {
    const m = mensagemDeErro(erro);
    estado.ultimo = { em: new Date().toISOString(), ok: false, erro: m };
    if (/channel_not_found|not_in_channel|user_not_found/.test(m)) estado.canal = undefined;
    registrar("erro", "slack", `Envio falhou: ${m}`);
    throw erro;
  }
}
