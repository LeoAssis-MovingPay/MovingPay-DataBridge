import Link from "next/link";
import type { ReactNode } from "react";

/** Peças de layout das telas novas (protótipo de 12/2026). Servem em server e client components. */

export type TomPainel = "ok" | "aviso" | "erro" | "info" | "neutro";

const ICONE: Record<TomPainel, string> = {
  ok: "M5 12.5l4.5 4.5L19 7",
  erro: "M7 7l10 10M17 7L7 17",
  aviso: "M12 7v6M12 16.5v.5",
  info: "M12 6v6l4 2",
  neutro: "M7 12h10",
};

export function Pilula({ tom, children, semIcone }: { tom: TomPainel; children: ReactNode; semIcone?: boolean }) {
  return (
    <span className="pn-pilula" data-tom={tom}>
      {semIcone ? null : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={ICONE[tom]} />
        </svg>
      )}
      {children}
    </span>
  );
}

export function Cabecalho({ titulo, sub, children }: { titulo: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="pn-cabecalho">
      <div>
        <h1>{titulo}</h1>
        {sub ? <p>{sub}</p> : null}
      </div>
      {children ? <div className="pn-cabecalho-acoes">{children}</div> : null}
    </header>
  );
}

export function KpiCard({
  rotulo,
  valor,
  sub,
  tom = "neutro",
  href,
}: {
  rotulo: string;
  valor: ReactNode;
  sub?: ReactNode;
  tom?: TomPainel;
  href?: string;
}) {
  const corpo = (
    <>
      <span className="pn-kpi-rotulo">{rotulo}</span>
      <strong className="pn-kpi-valor">{valor}</strong>
      {sub ? <span className="pn-kpi-sub">{sub}</span> : null}
    </>
  );
  return href ? (
    <Link href={href} className="pn-kpi" data-tom={tom}>
      {corpo}
    </Link>
  ) : (
    <div className="pn-kpi" data-tom={tom}>
      {corpo}
    </div>
  );
}

export function Kpis({ children, rotulo = "Resumo" }: { children: ReactNode; rotulo?: string }) {
  return (
    <section className="pn-kpis" aria-label={rotulo}>
      {children}
    </section>
  );
}

export function Cartao({
  titulo,
  extra,
  children,
  className,
  id,
}: {
  titulo?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={`pn-cartao${className ? ` ${className}` : ""}`} id={id}>
      {titulo || extra ? (
        <div className="pn-cartao-topo">
          {titulo ? <h2>{titulo}</h2> : <span />}
          {extra ? <div className="pn-cartao-extra">{extra}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Legenda({ itens }: { itens: { cor: string; rotulo: ReactNode }[] }) {
  return (
    <div className="pn-legenda">
      {itens.map((i, k) => (
        <span key={k}>
          <i style={{ background: i.cor }} aria-hidden="true" />
          {i.rotulo}
        </span>
      ))}
    </div>
  );
}

export function Nota({ children }: { children: ReactNode }) {
  return <p className="pn-nota">{children}</p>;
}
