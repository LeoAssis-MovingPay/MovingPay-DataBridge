import Link from "next/link";
import { verificarSaude, type StatusServico } from "@/lib/saude";

const COR: Record<StatusServico, string> = { ok: "ok", degradado: "aviso", falha: "erro", desligado: "neutro" };

/** Linha de saúde no topo da Visão geral; clica e vai para o Monitoramento. */
export async function FaixaSistema() {
  let saude: Awaited<ReturnType<typeof verificarSaude>> | null = null;
  try {
    saude = await verificarSaude();
  } catch {
    saude = null;
  }
  if (!saude) return null;
  return (
    <Link href="/monitoramento" className="pn-faixa" aria-label="Saúde do sistema: abrir o monitoramento">
      <span className="pn-faixa-rotulo">Sistema</span>
      {saude.servicos.map((s) => (
        <span key={s.id} className="pn-faixa-item" data-tom={COR[s.status]}>
          <i aria-hidden="true" />
          {s.nome.replace(/ · .*/, "")}
          <span>{s.status === "ok" ? s.destaque : s.destaque.toLowerCase()}</span>
        </span>
      ))}
      <span className="pn-faixa-ver">Ver monitoramento →</span>
    </Link>
  );
}
