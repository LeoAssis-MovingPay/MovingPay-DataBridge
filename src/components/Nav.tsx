"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/subadquirentes", label: "Subadquirentes" },
  { href: "/vendas", label: "Vendas" },
  { href: "/fontes", label: "Inventário" },
];

export function Nav() {
  const pathname = usePathname();

  return (
    <aside className="sidebar">
      <Link href="/" className="sidebar-marca">
        <svg className="sidebar-logo" viewBox="0 0 32 32" aria-hidden="true">
          <path
            d="M3 20c4-8 7-8 11 0s7 8 11 0 7-8 4-8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
        <span>
          MovingPay
          <small>DataBridge</small>
        </span>
      </Link>
      <nav className="sidebar-nav">
        {LINKS.map((link) => {
          const ativo = pathname === link.href;
          return (
            <Link key={link.href} href={link.href} className="sidebar-link" data-ativo={ativo ? "sim" : "nao"}>
              {link.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
