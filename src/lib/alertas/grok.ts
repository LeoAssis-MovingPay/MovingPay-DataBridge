import { mensagemDeErro, registrar } from "@/lib/registro";

/**
 * Grok (ou qualquer endpoint compatível com /chat/completions) para escrever o contexto dos alertas.
 * Só recebe o resumo do incidente e linhas do log, nunca dados de cliente.
 * .env:
 *   GROK_API_URL=https://.../v1/chat/completions   (endpoint do Grok Bot ou da API)
 *   GROK_API_KEY=...
 *   GROK_MODEL=...                                  (o nome do modelo que o endpoint usa)
 */

export type StatusGrok = {
  configurado: boolean;
  modelo: string | null;
  ultimaResposta: { em: string; ok: boolean; ms?: number; erro?: string } | null;
};

type Global = { __databridgeGrok?: StatusGrok["ultimaResposta"] };
const g = globalThis as unknown as Global;

function env(k: string) {
  return (process.env[k] ?? "").replace(/^["']|["']$/g, "").trim();
}

export function statusGrok(): StatusGrok {
  return {
    configurado: Boolean(env("GROK_API_URL") && env("GROK_MODEL")),
    modelo: env("GROK_MODEL") || null,
    ultimaResposta: g.__databridgeGrok ?? null,
  };
}

const SISTEMA =
  "Você ajuda o time de suporte da MovingPay a entender alertas do DataBridge (monitor de arquivos EDI, bancos e API). " +
  "Responda em português do Brasil, em no máximo 2 frases curtas, sem markdown, sem emoji. " +
  "Diga a causa mais provável e o que olhar primeiro, só com base nos fatos e no log enviados. " +
  "Se os fatos não bastarem, diga isso em vez de inventar.";

/** Devolve o texto do Grok ou `null` (desligado, erro ou demora): quem chama segue com o texto padrão. */
export async function perguntarGrok(pergunta: string, maxTokens = 160): Promise<string | null> {
  if (!statusGrok().configurado) return null;
  const inicio = performance.now();
  try {
    const r = await fetch(env("GROK_API_URL"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env("GROK_API_KEY") ? { Authorization: `Bearer ${env("GROK_API_KEY")}` } : {}),
      },
      body: JSON.stringify({
        model: env("GROK_MODEL"),
        temperature: 0.2,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: SISTEMA },
          { role: "user", content: pergunta },
        ],
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const ms = performance.now() - inicio;
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
    const json = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    const texto = json.choices?.[0]?.message?.content?.trim();
    if (!texto) throw new Error("resposta vazia");
    g.__databridgeGrok = { em: new Date().toISOString(), ok: true, ms: Math.round(ms) };
    return texto.slice(0, 900);
  } catch (erro) {
    const m = mensagemDeErro(erro);
    g.__databridgeGrok = { em: new Date().toISOString(), ok: false, erro: m };
    registrar("aviso", "grok", `Sem contexto do Grok, alerta sai com texto padrão: ${m}`, performance.now() - inicio);
    return null;
  }
}
