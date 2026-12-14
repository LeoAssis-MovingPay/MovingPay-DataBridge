"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { CardSubadquirente, CelulaMatriz, StatusCard } from "@/lib/dashboard-edi";
import { comPeriodo, type Periodo } from "@/lib/periodo";
import { FitaDias, iniciais, NOME_STATUS, TOM_STATUS } from "@/components/painel/edi";
import { Pilula } from "@/components/painel/ui";

type FiltroStatus = "atencao-todas" | "todas" | StatusCard;
type Ordem = "pior" | "nome" | "taxa";
type Visao = "cards" | "lista";

const PESO: Record<StatusCard, number> = { falha: 0, atencao: 1, operacional: 2 };

export function GradeSubadquirentes({
  cards,
  fitas,
  periodo,
  selecionado,
}: {
  cards: CardSubadquirente[];
  fitas: Record<number, CelulaMatriz[]>;
  periodo: Periodo;
  selecionado?: number;
}) {
  const ruins = cards.filter((c) => c.status !== "operacional").length;
  const [status, setStatus] = useState<FiltroStatus>(ruins ? "atencao-todas" : "todas");
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("pior");
  const [visao, setVisao] = useState<Visao>("cards");

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return cards
      .filter((c) => {
        if (status === "atencao-todas" && c.status === "operacional") return false;
        if (status !== "todas" && status !== "atencao-todas" && c.status !== status) return false;
        if (termo && !`${c.nome} ${c.id}`.toLowerCase().includes(termo)) return false;
        return true;
      })
      .sort((a, b) =>
        ordem === "nome"
          ? a.nome.localeCompare(b.nome, "pt-BR")
          : ordem === "taxa"
            ? a.taxaSucesso - b.taxaSucesso
            : PESO[a.status] - PESO[b.status] || b.falhas + b.atrasados - (a.falhas + a.atrasados) || a.nome.localeCompare(b.nome, "pt-BR"),
      );
  }, [cards, status, busca, ordem]);

  const filtros: { id: FiltroStatus; nome: string; qtd: number }[] = [
    { id: "atencao-todas", nome: "Precisam de atenção", qtd: ruins },
    { id: "todas", nome: "Todas", qtd: cards.length },
    { id: "falha", nome: "Falha", qtd: cards.filter((c) => c.status === "falha").length },
    { id: "atencao", nome: "Atenção", qtd: cards.filter((c) => c.status === "atencao").length },
    { id: "operacional", nome: "Ok", qtd: cards.filter((c) => c.status === "operacional").length },
  ];

  return (
    <div className="pn-grade-caixa">
      <div className="pn-filtros-linha">
        <div className="pn-seg" role="group" aria-label="Situação">
          {filtros.map((f) => (
            <button key={f.id} type="button" data-ativo={status === f.id ? "sim" : "nao"} onClick={() => setStatus(f.id)}>
              {f.nome} <span>{f.qtd}</span>
            </button>
          ))}
        </div>
        <label className="pn-busca">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou customer id" aria-label="Buscar subadquirente" />
        </label>
        <label className="pn-select">
          Ordenar
          <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>
            <option value="pior">Pior primeiro</option>
            <option value="taxa">Menor taxa de sucesso</option>
            <option value="nome">Nome</option>
          </select>
        </label>
        <div className="pn-seg pn-direita" role="group" aria-label="Visualização">
          <button type="button" data-ativo={visao === "cards" ? "sim" : "nao"} onClick={() => setVisao("cards")}>
            Cards
          </button>
          <button type="button" data-ativo={visao === "lista" ? "sim" : "nao"} onClick={() => setVisao("lista")}>
            Lista
          </button>
        </div>
      </div>

      {lista.length === 0 ? (
        <p className="pn-vazio">Nenhum subadquirente com esse filtro.</p>
      ) : visao === "cards" ? (
        <div className="pn-grade">
          {lista.map((c) => (
            <Link
              key={c.id}
              href={comPeriodo("/subadquirentes", periodo, { customer: c.id })}
              scroll={false}
              className="pn-sub"
              data-tom={TOM_STATUS[c.status]}
              data-sel={selecionado === c.id ? "sim" : "nao"}
            >
              <span className="pn-sub-topo">
                <span className="pn-avatar" data-tom={TOM_STATUS[c.status]}>
                  {iniciais(c.nome)}
                </span>
                <span className="pn-linha-texto">
                  <strong>{c.nome}</strong>
                  <span data-tom={TOM_STATUS[c.status]}>{c.motivoFalha || (c.status === "operacional" ? "Tudo em dia" : NOME_STATUS[c.status])}</span>
                </span>
              </span>
              <span className="pn-sub-taxa">
                <span>Sucesso no período</span>
                <strong>{c.taxaSucesso}%</strong>
              </span>
              <FitaDias celulas={fitas[c.id] ?? []} />
              <span className="pn-sub-rodape">
                <span>
                  EDI <strong>{c.ediConcluidos}</strong> de {c.ediEsperados}
                </span>
                <span>{c.ultimaLeitura ? `leitura ${c.ultimaLeitura.slice(11, 16)}` : "sem leitura"}</span>
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="pn-rolagem pn-tabela-caixa">
          <table className="pn-tabela">
            <thead>
              <tr>
                <th scope="col">Subadquirente</th>
                <th scope="col">Situação</th>
                <th scope="col">Sucesso</th>
                <th scope="col">EDI</th>
                <th scope="col">Com erro</th>
                <th scope="col">Atrasados</th>
                <th scope="col">14 dias</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id} data-sel={selecionado === c.id ? "sim" : "nao"}>
                  <th scope="row">
                    <Link href={comPeriodo("/subadquirentes", periodo, { customer: c.id })} scroll={false}>
                      {c.nome}
                    </Link>
                  </th>
                  <td>
                    <Pilula tom={TOM_STATUS[c.status]}>{NOME_STATUS[c.status]}</Pilula>
                  </td>
                  <td>{c.taxaSucesso}%</td>
                  <td>
                    {c.ediConcluidos} de {c.ediEsperados}
                  </td>
                  <td>{c.ediComErro || c.falhas || "—"}</td>
                  <td>{c.atrasados || "—"}</td>
                  <td style={{ minWidth: 160 }}>
                    <FitaDias celulas={fitas[c.id] ?? []} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="pn-nota">Quadradinhos: um por dia, dos últimos 14. Verde concluído, laranja parte com erro, vermelho erro, cinza sem arquivo.</p>
    </div>
  );
}
