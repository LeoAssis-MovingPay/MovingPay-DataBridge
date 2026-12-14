import { timingSafeEqual } from "node:crypto";
import { avaliarAlertas } from "@/lib/alertas/motor";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Chamada só pelo próprio servidor (checagem de fundo a cada 60 s), com o AUTH_SECRET no cabeçalho. */
export async function POST(request: Request) {
  const segredo = Buffer.from(process.env.AUTH_SECRET ?? "");
  const veio = Buffer.from(request.headers.get("x-databridge-interno") ?? "");
  if (!segredo.length || segredo.length !== veio.length || !timingSafeEqual(segredo, veio)) {
    return Response.json({ ok: false }, { status: 403 });
  }
  const r = await avaliarAlertas();
  return Response.json({ ok: true, ...r });
}
