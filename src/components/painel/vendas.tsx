import Link from "next/link";
import { brl, n } from "@/lib/format";
import { comPeriodo, type Periodo } from "@/lib/periodo";
import type { LinhaVenda, TotalVendas } from "@/lib/vendas";

const META_RANKING = 80;

/** % conciliado por dia (uma linha, escala 0–100 cortada no menor valor). */
export function LinhaConciliacao({ dias }: { dias: TotalVendas[] }) {
  const pontos = dias.filter((d) => d.vendas > 0);
  if (pontos.length < 2) return <p className="pn-vazio">Poucos dias com venda para desenhar a linha.</p>;
  const W = 640;
  const H = 210;
  const x0 = 44;
  const y0 = 12;
  const minimo = Math.max(0, Math.floor(Math.min(...pontos.map((p) => p.percentual), META_RANKING) / 10) * 10 - 5);
  const X = (i: number) => x0 + (i * (W - x0 - 14)) / (pontos.length - 1);
  const Y = (v: number) => y0 + ((100 - v) / (100 - minimo)) * (H - y0 - 30);
  const ticks = [minimo, Math.round((minimo + 100) / 2), 100];
  const marcas = [0, Math.floor((pontos.length - 1) / 2), pontos.length - 1];
  const ultimo = pontos[pontos.length - 1];
  return (
    <svg
      className="pn-svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Percentual conciliado por dia: ${pontos.map((p) => `${p.chave} ${p.percentual}%`).join(", ")}`}
    >
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={W - 14} y1={Y(t)} y2={Y(t)} className="pn-svg-grade" />
          <text x={x0 - 8} y={Y(t) + 4} textAnchor="end" className="pn-svg-texto">
            {t}%
          </text>
        </g>
      ))}
      <line x1={x0} x2={W - 14} y1={Y(META_RANKING)} y2={Y(META_RANKING)} className="pn-svg-meta" />
      <text x={W - 16} y={Y(META_RANKING) - 6} textAnchor="end" className="pn-svg-texto pn-svg-meta-texto">
        {META_RANKING}%
      </text>
      <polyline points={pontos.map((p, i) => `${X(i)},${Y(p.percentual)}`).join(" ")} className="pn-svg-linha" />
      {pontos.map((p, i) => (
        <circle key={p.chave} cx={X(i)} cy={Y(p.percentual)} r={i === pontos.length - 1 ? 5 : 3} className="pn-svg-ponto">
          <title>{`${p.chave}: ${p.percentual}% (${n(p.conciliadas)} de ${n(p.vendas)})`}</title>
        </circle>
      ))}
      <text x={X(pontos.length - 1) - 8} y={Y(ultimo.percentual) - 10} textAnchor="end" className="pn-svg-rotulo">
        {ultimo.percentual}%
      </text>
      {marcas.map((i) => (
        <text key={i} x={X(i)} y={H - 6} textAnchor="middle" className="pn-svg-texto">
          {pontos[i].chave.slice(8, 10)}/{pontos[i].chave.slice(5, 7)}
        </text>
      ))}
    </svg>
  );
}

export function BarrasBandeira({ bandeiras, periodo, base }: { bandeiras: TotalVendas[]; periodo: Periodo; base: Record<string, string | number | undefined> }) {
  if (!bandeiras.length) return <p className="pn-vazio">Sem vendas no filtro.</p>;
  const max = Math.max(1, ...bandeiras.map((b) => b.valor));
  return (
    <div className="pn-hbarras">
      {bandeiras.slice(0, 8).map((b) => (
        <Link key={b.chave} href={comPeriodo("/vendas", periodo, { ...base, bandeira: b.chave })} className="pn-hbarra" title={`${b.chave}: ${n(b.vendas)} vendas`}>
          <span className="pn-hbarra-nome">{b.chave || "—"}</span>
          <span className="pn-hbarra-trilho" aria-hidden="true">
            <i style={{ width: `${(b.valor / max) * 100}%` }} />
          </span>
          <span className="pn-hbarra-valor">{brl(b.valor)}</span>
          <span className="pn-hbarra-pct" data-tom={b.percentual < META_RANKING ? "erro" : undefined}>
            {b.percentual}%
          </span>
        </Link>
      ))}
    </div>
  );
}

export function RankingConciliacao({ linhas, periodo, base }: { linhas: LinhaVenda[]; periodo: Periodo; base: Record<string, string | number | undefined> }) {
  const comVenda = linhas.filter((l) => l.vendas > 0).sort((a, b) => a.percentual - b.percentual || b.vendas - a.vendas);
  if (!comVenda.length) return <p className="pn-vazio">Nenhuma venda neste filtro.</p>;
  const linha = (l: LinhaVenda) => {
    const baixo = l.percentual < META_RANKING;
    return (
      <Link key={l.id} href={comPeriodo("/vendas", periodo, { ...base, customer: l.id }, "nao-conciliadas")} className="pn-rank">
        <span className="pn-rank-icone" aria-label={baixo ? "Abaixo de 80%" : undefined}>
          {baixo ? "!" : ""}
        </span>
        <span className="pn-rank-nome">{l.nome}</span>
        <span className="pn-rank-trilho" aria-hidden="true">
          <i data-tom={baixo ? "erro" : "ok"} style={{ width: `${l.percentual}%` }} />
          <b style={{ left: `${META_RANKING}%` }} />
        </span>
        <strong>{l.percentual}%</strong>
        <span className="pn-meta">{brl(l.valor - l.valorConciliado)} pendente</span>
      </Link>
    );
  };
  return (
    <div className="pn-ranking">
      {comVenda.slice(0, 8).map(linha)}
      {comVenda.length > 8 ? (
        <details>
          <summary>Ver os {comVenda.length}</summary>
          {comVenda.slice(8).map(linha)}
        </details>
      ) : null}
    </div>
  );
}
