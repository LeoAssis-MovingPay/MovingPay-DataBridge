import { timingSafeEqual } from "node:crypto";
import { tokenGrok } from "@/lib/alertas/grok";

/** `Authorization: Bearer <DATABRIDGE_TOKEN_GROK>`; devolve a resposta de erro ou null se ok. */
export function negarSemToken(request: Request): Response | null {
  const esperado = Buffer.from(tokenGrok());
  const veio = Buffer.from((request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  if (!esperado.length) return Response.json({ ok: false, erro: "DATABRIDGE_TOKEN_GROK não configurado no servidor." }, { status: 503 });
  if (esperado.length !== veio.length || !timingSafeEqual(esperado, veio)) return Response.json({ ok: false, erro: "token inválido" }, { status: 401 });
  return null;
}
