import Link from "next/link";
import type { PontoSerieEdi } from "@/lib/dashboard-edi";
import { diaSemana, n } from "@/lib/format";

export function GraficosEdi({
  serie,
  dia,
}: {
  serie: PontoSerieEdi[];
  dia: string;
}) {
  const max = Math.max(...serie.map((p) => p.concluidos), 1);

  return (
    <section className="serie" aria-label="Arquivos nos últimos 7 dias">
      <header>
        <h2>Arquivos lidos · 7 dias</h2>
        <p>Comparar o dia com a semana · ponto vermelho = erro</p>
      </header>
      <ol>
        {serie.map((p) => {
          const altura = Math.max(4, Math.round((p.concluidos / max) * 100));
          return (
            <li key={p.dia} data-hoje={p.dia === dia ? "sim" : "nao"}>
              <Link href={`/?data=${p.dia}`}>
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
