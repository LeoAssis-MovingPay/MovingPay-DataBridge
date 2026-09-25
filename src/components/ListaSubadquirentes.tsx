"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { CardSubadquirente, StatusCard } from "@/lib/dashboard-edi";
import { n } from "@/lib/format";
import { comPeriodo, type Periodo } from "@/lib/periodo";

const STATUS: { id: StatusCard | "todas" | "olho"; label: string }[] = [
  { id: "olho", label: "Olho" },
  { id: "todas", label: "Todas" },
  { id: "falha", label: "Falha" },
  { id: "atencao", label: "Atenção" },
  { id: "operacional", label: "Ok" },
];

const ROTULO: Record<StatusCard, string> = {
  operacional: "Ok",
  atencao: "Atenção",
  falha: "Falha",
};

export function ListaSubadquirentes({
  cards,
  periodo,
}: {
  cards: CardSubadquirente[];
  periodo: Periodo;
}) {
  const [busca, setBusca] = useState("");
  const temAcao = cards.some((c) => c.status !== "operacional");
  const [status, setStatus] = useState<StatusCard | "todas" | "olho">(temAcao ? "olho" : "todas");

  const contagem = useMemo(
    () => ({
      olho: cards.filter((c) => c.status !== "operacional").length,
      todas: cards.length,
      falha: cards.filter((c) => c.status === "falha").length,
      atencao: cards.filter((c) => c.status === "atencao").length,
      operacional: cards.filter((c) => c.status === "operacional").length,
    }),
    [cards],
  );

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return cards.filter((c) => {
      if (status === "olho" && c.status === "operacional") return false;
      if (status !== "todas" && status !== "olho" && c.status !== status) return false;
      if (!q) return true;
      return c.nome.toLowerCase().includes(q) || String(c.id).includes(q);
    });
  }, [cards, busca, status]);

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
        <div className="lista-filtros" role="tablist" aria-label="Status">
          {STATUS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={status === item.id}
              data-ativo={status === item.id ? "sim" : "nao"}
              onClick={() => setStatus(item.id)}
            >
              <span>{item.label}</span>
              <span className="lista-filtros-n">{contagem[item.id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="lista-grid" role="table" aria-label="Subadquirentes">
        <div className="lista-cabeca lista-subs-row" role="row">
          <span role="columnheader">Empresa</span>
          <span role="columnheader">Id</span>
          <span role="columnheader">Status</span>
          <span role="columnheader" className="num">
            Ok
          </span>
          <span role="columnheader" className="num">
            Erro
          </span>
          <span role="columnheader" className="num">
            Atraso
          </span>
          <span role="columnheader" className="num">
            Taxa
          </span>
        </div>
        {visiveis.length === 0 ? (
          <p className="lista-vazio">Nenhuma subadquirente neste filtro.</p>
        ) : (
          visiveis.map((card) => (
            <Link
              key={card.id}
              href={comPeriodo("/", periodo, { customer: card.id }, "atrasos")}
              className="lista-linha lista-subs-row"
              data-status={card.status}
              role="row"
            >
              <span className="lista-nome" role="cell">
                {card.nome}
              </span>
              <span className="lista-id" role="cell">
                {card.id}
              </span>
              <span
                className="badge"
                role="cell"
                data-status={card.status}
                title={`${n(card.falhas)} arquivo${card.falhas === 1 ? "" : "s"} EDI com erro`}
              >
                {ROTULO[card.status]}
                <b>{n(card.falhas)}</b>
              </span>
              <span className="num" role="cell">
                {n(card.concluidos)}
              </span>
              <span className="num" role="cell" data-tom={card.falhas > 0 ? "erro" : undefined}>
                {n(card.falhas)}
              </span>
              <span className="num" role="cell" data-tom={card.atrasados > 0 || card.travados > 0 ? "aviso" : undefined}>
                {n(card.atrasados + card.travados)}
              </span>
              <span className="num" role="cell">
                {card.taxaSucesso}%
              </span>
            </Link>
          ))
        )}
      </div>
      <footer className="painel-rodape">{visiveis.length} resultados</footer>
    </section>
  );
}
