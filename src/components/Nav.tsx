"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { IcoNav, type IcoNavId } from "@/components/IcoNav";
import { NavbarBusca } from "@/components/NavbarBusca";
import { TemaToggle } from "@/components/TemaToggle";

const LINKS: { href: string; label: string; ico: IcoNavId }[] = [
  { href: "/", label: "Dashboard", ico: "dashboard" },
  { href: "/subadquirentes", label: "Subadquirentes", ico: "subs" },
  { href: "/vendas", label: "Vendas", ico: "vendas" },
  { href: "/fontes", label: "Inventário", ico: "fontes" },
];

function NavLinks() {
  const pathname = usePathname();
  const search = useSearchParams();
  const data = search.get("data");
  const qs = data && /^\d{4}-\d{2}-\d{2}$/.test(data) ? `?data=${data}` : "";

  return (
    <nav className="navbar-nav" aria-label="Principal">
      {LINKS.map((link) => {
        const ativo = pathname === link.href;
        return (
          <Link key={link.href} href={`${link.href}${qs}`} className="navbar-link" data-ativo={ativo ? "sim" : "nao"}>
            <IcoNav id={link.ico} />
            {link.label}
          </Link>
        );
      })}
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
      <Suspense fallback={<div className="navbar-busca" />}>
        <NavbarBusca />
      </Suspense>
      {sessao}
      <TemaToggle />
    </header>
  );
}
