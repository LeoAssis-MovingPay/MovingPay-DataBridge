import { negarSemToken } from "@/lib/alertas/acesso-grok";
import { receberResumo } from "@/lib/alertas/motor";
import { mensagemDeErro } from "@/lib/registro";

export const dynamic = "force-dynamic";

/** Grok Bot: { "texto": "..." } → resumo da manhã no Slack. */
export async function POST(request: Request) {
  const negado = negarSemToken(request);
  if (negado) return negado;
  const corpo = (await request.json().catch(() => ({}))) as { texto?: unknown };
  if (typeof corpo.texto !== "string" || !corpo.texto.trim()) return Response.json({ ok: false, erro: "envie texto" }, { status: 400 });
  try {
    await receberResumo(corpo.texto);
    return Response.json({ ok: true });
  } catch (erro) {
    return Response.json({ ok: false, erro: mensagemDeErro(erro) }, { status: 409 });
  }
}
