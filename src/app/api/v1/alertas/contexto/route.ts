import { negarSemToken } from "@/lib/alertas/acesso-grok";
import { receberContexto } from "@/lib/alertas/motor";
import { mensagemDeErro } from "@/lib/registro";

export const dynamic = "force-dynamic";

/** Grok Bot: { "chave": "...", "texto": "..." } → vai para o incidente e para a thread no Slack. */
export async function POST(request: Request) {
  const negado = negarSemToken(request);
  if (negado) return negado;
  const corpo = (await request.json().catch(() => ({}))) as { chave?: unknown; texto?: unknown };
  if (typeof corpo.chave !== "string" || typeof corpo.texto !== "string" || !corpo.texto.trim()) {
    return Response.json({ ok: false, erro: "envie chave e texto" }, { status: 400 });
  }
  try {
    await receberContexto(corpo.chave, corpo.texto);
    return Response.json({ ok: true });
  } catch (erro) {
    return Response.json({ ok: false, erro: mensagemDeErro(erro) }, { status: 409 });
  }
}
