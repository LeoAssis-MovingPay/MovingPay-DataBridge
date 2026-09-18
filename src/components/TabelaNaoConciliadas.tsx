import type { VendaNaoConciliada } from "@/lib/vendas";
import { brl } from "@/lib/vendas";

export function TabelaNaoConciliadas({ vendas }: { vendas: VendaNaoConciliada[] }) {
  return (
    <section className="painel" id="nao-conciliadas">
      <div className="painel-barra">
        <h2 className="painel-titulo">Sem resolução EDI</h2>
        <span className="painel-count">{vendas.length} listadas</span>
      </div>
      <div className="tabela-wrap painel-tabela">
        <table className="tabela">
          <thead>
            <tr>
              <th>NSU</th>
              <th>Autorização</th>
              <th>Adquirente</th>
              <th>Bandeira</th>
              <th>Data</th>
              <th className="num">Valor</th>
            </tr>
          </thead>
          <tbody>
            {vendas.length === 0 ? (
              <tr>
                <td colSpan={6}>Nenhuma venda pendente de EDI neste filtro.</td>
              </tr>
            ) : (
              vendas.map((v) => (
                <tr key={v.id} data-tom="aviso">
                  <td>
                    <code>{v.nsu || "—"}</code>
                  </td>
                  <td>
                    <code>{v.autorizacao || "—"}</code>
                  </td>
                  <td>
                    {v.nomeAdquirente || v.codigoAdquirente || "—"}
                    {v.nomeAdquirente && v.codigoAdquirente ? (
                      <span className="muted"> · {v.codigoAdquirente}</span>
                    ) : null}
                  </td>
                  <td>{v.bandeira || "—"}</td>
                  <td>{v.dataVenda || "—"}</td>
                  <td className="num">{brl(v.valor)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
