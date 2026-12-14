import { auth } from "@/auth";
import { reconhecer, silenciar } from "@/lib/alertas/motor";
import { mensagemDeErro } from "@/lib/registro";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const corpo = (await request.json().catch(() => ({}))) as { chave?: string; acao?: string; minutos?: number };
  if (!corpo.chave) return Response.json({ ok: false, erro: "chave obrigatória" }, { status: 400 });
  const sessao = await auth();
  const quem = sessao?.user?.name || sessao?.user?.email || "alguém no painel";
  try {
    if (corpo.acao === "reconhecer") await reconhecer(corpo.chave, quem);
    else if (corpo.acao === "silenciar") await silenciar(corpo.chave, Math.min(1440, Math.max(5, Number(corpo.minutos) || 60)), quem);
    else return Response.json({ ok: false, erro: "acao deve ser reconhecer ou silenciar" }, { status: 400 });
    return Response.json({ ok: true });
  } catch (erro) {
    return Response.json({ ok: false, erro: mensagemDeErro(erro) }, { status: 409 });
  }
}
