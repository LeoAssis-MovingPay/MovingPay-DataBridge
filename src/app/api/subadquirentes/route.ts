import { DbUnavailableError } from "@/lib/db";
import { listarSubadquirentes } from "@/lib/subadquirentes";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const lista = await listarSubadquirentes();
    return Response.json(lista.map((s) => ({ id: s.id, nome: s.nome })));
  } catch (erro) {
    if (erro instanceof DbUnavailableError) return Response.json([]);
    throw erro;
  }
}
