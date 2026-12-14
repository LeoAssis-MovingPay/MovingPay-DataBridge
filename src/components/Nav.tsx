"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { IcoNav, type IcoNavId } from "@/components/IcoNav";
import { NavbarBusca } from "@/components/NavbarBusca";
import { TemaToggle } from "@/components/TemaToggle";
import { recorteDaUrl } from "@/lib/periodo";

type LinkNav = { href: string; label: string; ico: IcoNavId };

const GRUPOS: { titulo: string; links: LinkNav[] }[] = [
  {
    titulo: "EDI",
    links: [
      { href: "/", label: "Visão geral", ico: "dashboard" },
      { href: "/arquivos", label: "Arquivos EDI", ico: "arquivos" },
      { href: "/subadquirentes", label: "Subadquirentes", ico: "subs" },
      { href: "/vendas", label: "Vendas", ico: "vendas" },
    ],
  },
  {
    titulo: "Sistema",
    links: [
      { href: "/monitoramento", label: "Monitoramento", ico: "monitor" },
      { href: "/alertas", label: "Alertas", ico: "alerta" },
      { href: "/fontes", label: "Inventário", ico: "fontes" },
    ],
  },
];

const LINKS = GRUPOS.flatMap((g) => g.links);

function NavLinks() {
  const pathname = usePathname();
  const search = useSearchParams();
  const qs = recorteDaUrl(search);

  return (
    <nav className="navbar-nav" aria-label="Principal">
      {GRUPOS.map((grupo) => (
        <div key={grupo.titulo} className="navbar-grupo">
          <span className="navbar-grupo-titulo">{grupo.titulo}</span>
          {grupo.links.map((link) => {
            const ativo = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
            const destino = link.href === "/monitoramento" || link.href === "/alertas" || link.href === "/fontes" ? link.href : `${link.href}${qs}`;
            return (
              <Link key={link.href} href={destino} className="navbar-link" data-ativo={ativo ? "sim" : "nao"}>
                <IcoNav id={link.ico} />
                {link.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function Nav({ sessao }: { sessao: ReactNode }) {
  return (
    <header className="navbar">
      <Link href="/" className="navbar-marca">
        <span className="navbar-mp" aria-hidden="true">
          <span>M</span>
        </span>
        <span>
          MovingPay
          <small>DataBridge</small>
        </span>
      </Link>
      <Suspense fallback={<div className="navbar-busca" />}>
        <NavbarBusca />
      </Suspense>
      <Suspense
        fallback={
          <nav className="navbar-nav" aria-hidden="true">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href} className="navbar-link">
                <IcoNav id={link.ico} />
                {link.label}
              </Link>
            ))}
          </nav>
        }
      >
        <NavLinks />
      </Suspense>
      <div className="navbar-rodape">
        {sessao}
        <TemaToggle />
      </div>
    </header>
  );
}
