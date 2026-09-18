import Link from "next/link";
import type { CardSubadquirente, ConsolidadoEdi } from "@/lib/dashboard-edi";
import { n, nomeCurto } from "@/lib/format";

type Fatia = { label: string; valor: number; tom: "ok" | "aviso" | "erro" };

function Donut({ fatias, centro }: { fatias: Fatia[]; centro: string }) {
  const total = fatias.reduce((s, f) => s + f.valor, 0);
  const r = 36;
  const circ = 2 * Math.PI * r;
  let acc = 0;

  return (
    <div className="grafico-donut">
      <svg viewBox="0 0 96 96" className="donut" aria-hidden="true">
        <circle className="donut-track" cx="48" cy="48" r={r} />
        {total === 0
          ? null
          : fatias
              .filter((f) => f.valor > 0)
              .map((f) => {
                const dash = (f.valor / total) * circ;
                const offset = acc;
                acc += dash;
                return (
                  <circle
                    key={f.label}
                    className="donut-fatia"
                    data-tom={f.tom}
                    cx="48"
                    cy="48"
                    r={r}
                    strokeDasharray={`${dash} ${circ - dash}`}
                    strokeDashoffset={-offset}
                    transform="rotate(-90 48 48)"
                  />
                );
              })}
        <text x="48" y="50" textAnchor="middle">
          {centro}
        </text>
      </svg>
      <ul>
        {fatias.map((f) => (
          <li key={f.label} data-tom={f.tom}>
            <span>{f.label}</span>
            <strong>{n(f.valor)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Barras({
  linhas,
}: {
  linhas: { label: string; title?: string; valor: number; href?: string }[];
}) {
  const max = Math.max(...linhas.map((l) => l.valor), 1);
  return (
    <ul className="grafico-barras">
      {linhas.length === 0 ? (
        <li className="grafico-vazio">Nenhum erro de arquivo neste dia.</li>
      ) : (
        linhas.map((l) => {
          const corpo = (
            <>
              <span title={l.title}>{l.label}</span>
              <b style={{ width: `${(l.valor / max) * 100}%` }} />
              <em>{n(l.valor)}</em>
            </>
          );
          return (
            <li key={l.title || l.label}>
              {l.href ? <Link href={l.href}>{corpo}</Link> : <div>{corpo}</div>}
            </li>
          );
        })
      )}
    </ul>
  );
}

export function GraficosEdi({
  cards,
  consolidado,
  dia,
}: {
  cards: CardSubadquirente[];
  consolidado: ConsolidadoEdi;
  dia: string;
}) {
  const status: Fatia[] = [
    { label: "Ok", valor: consolidado.operacionais, tom: "ok" },
    { label: "Atenção", valor: consolidado.atencao, tom: "aviso" },
    { label: "Falha", valor: consolidado.falhas, tom: "erro" },
  ];
  const arquivos: Fatia[] = [
    { label: "Ok", valor: consolidado.concluidos, tom: "ok" },
    { label: "Erro", valor: consolidado.arquivosComErro, tom: "erro" },
    { label: "Faltando", valor: consolidado.pendentes, tom: "aviso" },
  ];
  const top = [...cards]
    .filter((c) => c.falhas > 0)
    .sort((a, b) => b.falhas - a.falhas || a.nome.localeCompare(b.nome, "pt-BR"))
    .slice(0, 6)
    .map((c) => ({
      label: nomeCurto(c.nome),
      title: c.nome,
      valor: c.falhas,
      href: `/?data=${dia}&customer=${c.id}#detalhes`,
    }));

  return (
    <section className="graficos" aria-label="Gráficos do dia">
      <article className="grafico">
        <h2>Subs no dia</h2>
        <Donut fatias={status} centro={n(consolidado.subadquirentes)} />
      </article>
      <article className="grafico">
        <h2>Arquivos</h2>
        <Donut fatias={arquivos} centro={`${consolidado.taxaSucesso}%`} />
      </article>
      <article className="grafico">
        <h2>Mais erros de EDI</h2>
        <Barras linhas={top} />
      </article>
    </section>
  );
}
