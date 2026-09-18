"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { brl, n } from "@/lib/format";
import type { LinhaVenda } from "@/lib/vendas";

export function ListaVendas({
  linhas,
  dia,
  codigoAdquirente,
  bandeira,
}: {
  linhas: LinhaVenda[];
  dia: string;
  codigoAdquirente?: string;
  bandeira?: string;
}) {
  const [busca, setBusca] = useState("");

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return linhas;
    return linhas.filter((l) => l.nome.toLowerCase().includes(q) || String(l.id).includes(q));
  }, [linhas, busca]);

  function href(id: number) {
    const q = new URLSearchParams({ data: dia, customer: String(id) });
    if (codigoAdquirente) q.set("adquirente", codigoAdquirente);
    if (bandeira) q.set("bandeira", bandeira);
    return `/vendas?${q.toString()}#nao-conciliadas`;
  }

  return (
    <section className="painel">
      <div className="painel-barra">
        <input
          type="text"
          className="lista-busca"
          placeholder="Buscar"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          aria-label="Buscar subadquirente"
        />
      </div>
      <div className="lista-grid lista-vendas" role="table" aria-label="Vendas conciliadas">
        <div className="lista-cabeca lista-vendas-row" role="row">
          <span role="columnheader">Empresa</span>
          <span role="columnheader">Id</span>
          <span role="columnheader" className="num">
            Vendas
          </span>
          <span role="columnheader" className="num">
            Conciliadas
          </span>
          <span role="columnheader" className="num">
            EDI
          </span>
          <span role="columnheader" className="num">
            Valor
          </span>
        </div>
        {visiveis.length === 0 ? (
          <p className="lista-vazio">Nenhuma venda neste filtro.</p>
        ) : (
          visiveis.map((linha) => (
            <Link
              key={linha.id}
              href={href(linha.id)}
              className="lista-linha lista-vendas-row"
              data-status={statusDe(linha)}
              role="row"
            >
              <span className="lista-nome" role="cell">
                {linha.nome}
              </span>
              <span className="lista-id" role="cell">
                {linha.id}
              </span>
              <span className="num" role="cell">
                {n(linha.vendas)}
              </span>
              <span className="num" role="cell">
                {n(linha.conciliadas)}
              </span>
              <span className="badge" role="cell" data-status={statusDe(linha)}>
                {linha.percentual}%
              </span>
              <span className="num" role="cell">
                {brl(linha.valor)}
              </span>
            </Link>
          ))
        )}
      </div>
      <footer className="painel-rodape">{visiveis.length} resultados</footer>
    </section>
  );
}

function statusDe(linha: LinhaVenda): "falha" | "atencao" | "operacional" {
  if (linha.vendas === 0) return "atencao";
  if (linha.percentual < 80) return "falha";
  if (linha.percentual < 100) return "atencao";
  return "operacional";
}
