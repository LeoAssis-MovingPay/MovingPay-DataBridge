import { auth } from "@/auth";
import { testarGrok, testarSlack } from "@/lib/alertas/motor";
import { mensagemDeErro } from "@/lib/registro";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { alvo } = (await request.json().catch(() => ({}))) as { alvo?: string };
  const sessao = await auth();
  const quem = sessao?.user?.name || sessao?.user?.email || "alguém no painel";
  try {
    if (alvo === "slack") {
      await testarSlack(quem);
      return Response.json({ ok: true, mensagem: "Mensagem de teste enviada ao grupo." });
    }
    if (alvo === "grok") {
      const resposta = await testarGrok();
      return Response.json({ ok: true, mensagem: resposta });
    }
    return Response.json({ ok: false, erro: "alvo deve ser slack ou grok" }, { status: 400 });
  } catch (erro) {
    return Response.json({ ok: false, erro: mensagemDeErro(erro) }, { status: 502 });
  }
}
