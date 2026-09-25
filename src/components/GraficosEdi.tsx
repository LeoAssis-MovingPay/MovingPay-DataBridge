import Link from "next/link";
import type { PontoSerieEdi } from "@/lib/dashboard-edi";
import { diaSemana, n } from "@/lib/format";
import { comPeriodo, ehDiaUnico, umDia, type Periodo } from "@/lib/periodo";

export function GraficosEdi({
  serie,
  periodo,
}: {
  serie: PontoSerieEdi[];
  periodo: Periodo;
}) {
  const max = Math.max(...serie.map((p) => p.concluidos), 1);
  const diaUnico = ehDiaUnico(periodo);
  const titulo = diaUnico ? "Arquivos lidos · 7 dias" : `Arquivos lidos · ${serie.length} dias`;
  const legenda = diaUnico
    ? "Comparar o dia com a semana · ponto vermelho = erro"
    : "Cada barra é um dia do período · ponto vermelho = erro";

  return (
    <section className="serie" aria-label={titulo}>
      <header>
        <h2>{titulo}</h2>
        <p>{legenda}</p>
      </header>
      <ol>
        {serie.map((p) => {
          const altura = Math.max(4, Math.round((p.concluidos / max) * 100));
          return (
            <li key={p.dia} data-hoje={diaUnico && p.dia === periodo.ate ? "sim" : "nao"}>
              <Link href={comPeriodo("/", umDia(p.dia))}>
                <span className="serie-col">
                  <b style={{ height: `${altura}%` }} />
                  {p.erros > 0 ? (
                    <i className="serie-erro" title={`${n(p.erros)} arquivo${p.erros === 1 ? "" : "s"} com erro`} />
                  ) : null}
                </span>
                <strong>{n(p.concluidos)}</strong>
                <em>
                  {diaSemana(p.dia)} {p.dia.slice(8)}
                </em>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
