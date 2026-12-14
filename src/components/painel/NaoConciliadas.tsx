"use client";

import { useMemo, useState } from "react";
import { brl } from "@/lib/format";
import type { VendaNaoConciliada } from "@/lib/vendas";
import { Pilula } from "@/components/painel/ui";

export function NaoConciliadas({ vendas }: { vendas: VendaNaoConciliada[] }) {
  const motivos = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of vendas) m.set(v.motivo, (m.get(v.motivo) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [vendas]);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [busca, setBusca] = useState("");

  const linhas = vendas.filter((v) => {
    if (motivo && v.motivo !== motivo) return false;
    const t = busca.trim().toLowerCase();
    return !t || `${v.nsu} ${v.autorizacao} ${v.nomeAdquirente} ${v.bandeira}`.toLowerCase().includes(t);
  });

  if (!vendas.length) return <p className="pn-vazio">Nenhuma venda pendente de conciliação neste filtro.</p>;

  return (
    <div className="pn-arquivos">
      <div className="pn-filtros-linha">
        <button type="button" className="pn-chip" data-ativo={!motivo ? "sim" : "nao"} onClick={() => setMotivo(null)}>
          Todos os motivos <span>{vendas.length}</span>
        </button>
        {motivos.map(([m, qtd]) => (
          <button key={m} type="button" className="pn-chip" data-ativo={motivo === m ? "sim" : "nao"} onClick={() => setMotivo(m)}>
            {m} <span>{qtd}</span>
          </button>
        ))}
        <label className="pn-busca">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="NSU, autorização, adquirente" aria-label="Buscar venda" />
        </label>
      </div>
      <div className="pn-rolagem pn-tabela-caixa">
        <table className="pn-tabela">
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">NSU</th>
              <th scope="col">Autorização</th>
              <th scope="col">Adquirente</th>
              <th scope="col">Bandeira</th>
              <th scope="col" className="pn-num">
                Valor
              </th>
              <th scope="col">Motivo</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((v) => (
              <tr key={v.id}>
                <td className="pn-mudo pn-nowrap">{v.dataVenda.replace("T", " ").slice(0, 16)}</td>
                <td className="pn-mono">{v.nsu || "—"}</td>
                <td className="pn-mono">{v.autorizacao || "—"}</td>
                <td>{v.nomeAdquirente || v.codigoAdquirente || "—"}</td>
                <td>{v.bandeira || "—"}</td>
                <td className="pn-num pn-nowrap">{brl(v.valor)}</td>
                <td>
                  <Pilula tom={/não recebido|sem adquirente/i.test(v.motivo) ? "aviso" : /falha|erro/i.test(v.motivo) ? "erro" : "info"} semIcone>
                    {v.motivo}
                  </Pilula>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pn-nota">
        {linhas.length} de {vendas.length} (lista até 200 vendas pendentes, da maior para a menor).
      </p>
    </div>
  );
}
