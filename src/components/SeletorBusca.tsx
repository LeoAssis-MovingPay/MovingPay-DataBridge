"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type OpcaoSeletor = {
  id: string;
  nome: string;
};

export function SeletorBusca({
  name,
  valor,
  vazio = "Todas",
  opcoes,
  onEscolheu,
}: {
  name: string;
  valor: string;
  vazio?: string;
  opcoes: OpcaoSeletor[];
  onEscolheu: (form: HTMLFormElement) => void;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [atual, setAtual] = useState(valor);

  useEffect(() => {
    setAtual(valor);
  }, [valor]);

  useEffect(() => {
    if (!aberto) return;
    buscaRef.current?.focus();
    function fechar(e: MouseEvent) {
      if (!raiz.current?.contains(e.target as Node)) setAberto(false);
    }
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape") setAberto(false);
    }
    document.addEventListener("mousedown", fechar);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fechar);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const escolhida = opcoes.find((o) => o.id === atual);
  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return opcoes;
    return opcoes.filter((o) => o.nome.toLowerCase().includes(q) || o.id.toLowerCase().includes(q));
  }, [opcoes, busca]);

  function escolher(id: string) {
    setAtual(id);
    setAberto(false);
    setBusca("");
    const form = raiz.current?.closest("form");
    if (!form) return;
    const hidden = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    if (hidden) hidden.value = id;
    onEscolheu(form);
  }

  return (
    <div className="seletor" ref={raiz}>
      <input type="hidden" name={name} value={atual} />
      <button
        type="button"
        className="seletor-btn"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        onClick={() => setAberto((v) => !v)}
      >
        <span className="seletor-btn-txt">{escolhida ? escolhida.nome : vazio}</span>
        {escolhida ? <em>{escolhida.id}</em> : null}
      </button>
      {aberto ? (
        <div className="seletor-painel">
          <input
            ref={buscaRef}
            type="search"
            className="seletor-busca"
            placeholder="Buscar"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <ul className="seletor-lista" role="listbox">
            <li>
              <button type="button" data-ativo={!atual ? "sim" : "nao"} onMouseDown={(e) => { e.preventDefault(); escolher(""); }}>
                {vazio}
              </button>
            </li>
            {visiveis.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  data-ativo={atual === o.id ? "sim" : "nao"}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    escolher(o.id);
                  }}
                >
                  <span>{o.nome}</span>
                  <em>{o.id}</em>
                </button>
              </li>
            ))}
            {visiveis.length === 0 ? <li className="seletor-vazio">Nada encontrado</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
