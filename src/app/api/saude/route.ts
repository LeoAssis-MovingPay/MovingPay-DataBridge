import { verificarSaude } from "@/lib/saude";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const forcar = new URL(request.url).searchParams.get("forcar") === "1";
  const saude = await verificarSaude({ forcar });
  return Response.json(saude, { headers: { "Cache-Control": "no-store" } });
}
