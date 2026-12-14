import { auth } from "@/auth";
import { lerConfig, salvarConfig } from "@/lib/alertas/config";
import { registrar } from "@/lib/registro";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(lerConfig());
}

export async function PUT(request: Request) {
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return Response.json({ ok: false, erro: "JSON inválido." }, { status: 400 });
  }
  const sessao = await auth();
  const cfg = salvarConfig(corpo);
  registrar("info", "alertas", `Configuração de alertas salva por ${sessao?.user?.email ?? "usuário sem SSO"}`);
  return Response.json({ ok: true, config: cfg });
}
