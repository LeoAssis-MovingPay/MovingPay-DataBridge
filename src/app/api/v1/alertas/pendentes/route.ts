import { negarSemToken } from "@/lib/alertas/acesso-grok";
import { pendentesParaGrok } from "@/lib/alertas/motor";

export const dynamic = "force-dynamic";

/** Grok Bot: o que está esperando texto (contexto de incidentes e resumo da manhã). */
export async function GET(request: Request) {
  const negado = negarSemToken(request);
  if (negado) return negado;
  return Response.json({ ok: true, ...pendentesParaGrok() });
}
