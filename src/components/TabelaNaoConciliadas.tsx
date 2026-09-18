import type { VendaNaoConciliada } from "@/lib/vendas";
import { brl } from "@/lib/vendas";

export function TabelaNaoConciliadas({ vendas }: { vendas: VendaNaoConciliada[] }) {
  const motivos = new Map<string, number>();
  for (const v of vendas) motivos.set(v.motivo, (motivos.get(v.motivo) ?? 0) + 1);

  return (
    <section className="painel" id="nao-conciliadas">
      <div className="painel-barra">
        <h2 className="painel-titulo">Sem resolução EDI</h2>
        <span className="painel-count">{vendas.length} listadas</span>
      </div>
      {motivos.size > 0 ? (
        <ul className="motivo-resumo">
          {[...motivos.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([motivo, qtd]) => (
              <li key={motivo}>
                <strong>{qtd}</strong> {motivo}
              </li>
            ))}
        </ul>
      ) : null}
      <div className="tabela-wrap painel-tabela">
        <table className="tabela">
          <thead>
            <tr>
              <th>NSU</th>
              <th>Autorização</th>
              <th>Adquirente</th>
              <th>Bandeira</th>
              <th>Motivo</th>
              <th>Data</th>
              <th className="num">Valor</th>
            </tr>
          </thead>
          <tbody>
            {vendas.length === 0 ? (
              <tr>
                <td colSpan={7}>Nenhuma venda pendente de EDI neste filtro.</td>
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
                  <td>{v.motivo}</td>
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
