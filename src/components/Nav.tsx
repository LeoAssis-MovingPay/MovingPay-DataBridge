"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { TemaToggle } from "@/components/TemaToggle";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/subadquirentes", label: "Subadquirentes" },
  { href: "/vendas", label: "Vendas" },
  { href: "/fontes", label: "Inventário" },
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
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Nav() {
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
                {link.label}
              </Link>
            ))}
          </nav>
        }
      >
        <NavLinks />
      </Suspense>
      <TemaToggle />
    </header>
  );
}
