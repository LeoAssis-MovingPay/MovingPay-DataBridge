import { BackofficeHttpError } from "@/lib/backoffice-http";
import { DbUnavailableError } from "@/lib/db";
import { reprocessarEdisEmMassa } from "@/lib/reprocessar-edi";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function diaValido(valor: unknown): valor is string {
  return typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor);
}

export async function POST(request: Request) {
  let body: { dia?: unknown; customerId?: unknown; ids?: unknown };
  try {
    body = (await request.json()) as { dia?: unknown; customerId?: unknown; ids?: unknown };
  } catch {
    return Response.json({ ok: false, erro: "JSON invalido." }, { status: 400 });
  }

  if (!diaValido(body.dia)) {
    return Response.json({ ok: false, erro: "Informe o dia (AAAA-MM-DD)." }, { status: 400 });
  }

  const customerId =
    typeof body.customerId === "number" && Number.isInteger(body.customerId) && body.customerId > 0
      ? body.customerId
      : typeof body.customerId === "string" && /^\d+$/.test(body.customerId)
        ? Number(body.customerId)
        : undefined;

  const ids = Array.isArray(body.ids)
    ? body.ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
    : undefined;

  try {
    const resultado = await reprocessarEdisEmMassa({ dia: body.dia, customerId, ids });
    return Response.json({ ok: true, ...resultado });
  } catch (erro) {
    if (erro instanceof BackofficeHttpError) {
      return Response.json({ ok: false, erro: erro.message }, { status: erro.status && erro.status < 500 ? erro.status : 502 });
    }
    if (erro instanceof DbUnavailableError) {
      const detalhe = erro.cause instanceof Error ? erro.cause.message : String(erro.cause);
      return Response.json({ ok: false, erro: detalhe }, { status: 503 });
    }
    const detalhe = erro instanceof Error ? erro.message : String(erro);
    return Response.json({ ok: false, erro: detalhe }, { status: 500 });
  }
}
