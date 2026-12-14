import { mensagemDeErro, registrar } from "@/lib/registro";
import { BackofficeHttpError } from "@/lib/backoffice-http";
import { DbUnavailableError } from "@/lib/db";
import { normalizarPeriodo } from "@/lib/periodo";
import { reprocessarEdisEmMassa } from "@/lib/reprocessar-edi";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Corpo = { de?: unknown; ate?: unknown; dia?: unknown; customerId?: unknown; ids?: unknown };

function diaValido(valor: unknown): valor is string {
  return typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor);
}

export async function POST(request: Request) {
  let body: Corpo;
  try {
    body = (await request.json()) as Corpo;
  } catch {
    return Response.json({ ok: false, erro: "JSON invalido." }, { status: 400 });
  }

  const de = diaValido(body.de) ? body.de : diaValido(body.dia) ? body.dia : undefined;
  const ate = diaValido(body.ate) ? body.ate : de;
  if (!de || !ate) {
    return Response.json({ ok: false, erro: "Informe o periodo (AAAA-MM-DD)." }, { status: 400 });
  }
  const periodo = normalizarPeriodo(de, ate);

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
    const resultado = await reprocessarEdisEmMassa({ periodo, customerId, ids });
    registrar("info", "reprocessar", `Reprocessamento pedido (${de}${ate !== de ? ` a ${ate}` : ""}${ids?.length ? `, ${ids.length} arquivo(s)` : ""})`);
    return Response.json({ ok: true, ...resultado });
  } catch (erro) {
    registrar("erro", "reprocessar", `PUT /api/v3/arquivos/reprocessar falhou: ${mensagemDeErro(erro)}`);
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
