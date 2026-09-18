"use client";

import { IcoNav, type IcoNavId } from "@/components/IcoNav";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

type Resultado = {
  href: string;
  titulo: string;
  detalhe: string;
  ico: IcoNavId;
};

const PAGINAS: Resultado[] = [
  { href: "/", titulo: "Dashboard", detalhe: "EDI do dia", ico: "dashboard" },
  { href: "/subadquirentes", titulo: "Subadquirentes", detalhe: "Mural e exceções", ico: "subs" },
  { href: "/vendas", titulo: "Vendas", detalhe: "Conciliação EDI", ico: "vendas" },
  { href: "/fontes", titulo: "Inventário", detalhe: "Fontes e vínculos", ico: "fontes" },
];

export function NavbarBusca() {
  const router = useRouter();
  const search = useSearchParams();
  const data = search.get("data");
  const qs = data && /^\d{4}-\d{2}-\d{2}$/.test(data) ? `?data=${data}` : "";

  const [q, setQ] = useState("");
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const [subs, setSubs] = useState<{ id: number; nome: string }[]>([]);
  const caixa = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/subadquirentes")
      .then((r) => (r.ok ? r.json() : []))
      .then((lista: { id: number; nome: string }[]) => setSubs(Array.isArray(lista) ? lista : []))
      .catch(() => setSubs([]));
  }, []);

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAberto(true);
        campo.current?.focus();
      }
      if (e.key === "Escape") {
        setAberto(false);
        campo.current?.blur();
      }
    }
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);

  const resultados = useMemo(() => {
    const termo = q.trim().toLowerCase();
    const paginas = PAGINAS.map((p) => ({ ...p, href: `${p.href}${qs}` }));
    const clientes = subs.map((s) => ({
      href: `/${qs ? `${qs}&` : "?"}customer=${s.id}`,
      titulo: s.nome,
      detalhe: `Sub #${s.id}`,
      ico: "cliente" as const,
    }));
    const todos = [...paginas, ...clientes];
    if (!termo) return paginas;
    return todos.filter((item) => item.titulo.toLowerCase().includes(termo) || item.detalhe.toLowerCase().includes(termo)).slice(0, 8);
  }, [q, qs, subs]);

  useEffect(() => {
    setAtivo(0);
  }, [q]);

  function ir(href: string) {
    setAberto(false);
    setQ("");
    router.push(href);
  }

  return (
    <div className="navbar-busca" ref={caixa} data-aberto={aberto ? "sim" : "nao"}>
      <label className="navbar-busca-campo">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M16 16.5 20 20.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <input
          ref={campo}
          type="search"
          placeholder="Buscar página ou subadquirente"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setAberto(true)}
          onBlur={(e) => {
            if (!caixa.current?.contains(e.relatedTarget as Node)) setAberto(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setAtivo((i) => Math.min(i + 1, Math.max(resultados.length - 1, 0)));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setAtivo((i) => Math.max(i - 1, 0));
            }
            if (e.key === "Enter" && resultados[ativo]) {
              e.preventDefault();
              ir(resultados[ativo].href);
            }
          }}
          aria-label="Buscar página ou subadquirente"
          aria-expanded={aberto}
          aria-controls="navbar-busca-lista"
        />
        <kbd>Ctrl K</kbd>
      </label>
      <ul id="navbar-busca-lista" className="navbar-busca-lista" role="listbox">
        {resultados.length === 0 ? (
          <li className="navbar-busca-vazio">Nada encontrado.</li>
        ) : (
          resultados.map((item, i) => (
            <li key={item.href} role="option" aria-selected={i === ativo}>
              <button
                type="button"
                data-ativo={i === ativo ? "sim" : "nao"}
                onMouseEnter={() => setAtivo(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  ir(item.href);
                }}
              >
                <IcoNav id={item.ico} />
                <span>
                  {item.titulo}
                  <em>{item.detalhe}</em>
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
