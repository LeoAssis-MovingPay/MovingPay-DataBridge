import Link from "next/link";
import { Kpi } from "@/components/DashboardEdi";
import { TabelaNaoConciliadas } from "@/components/TabelaNaoConciliadas";
import { brl, n } from "@/lib/format";
import { comPeriodo, rotuloPeriodo, type Periodo } from "@/lib/periodo";
import type { ConsolidadoVendas, LinhaVenda, VendaNaoConciliada } from "@/lib/vendas";

export function LeituraVendas({
  consolidado,
  periodo,
}: {
  consolidado: ConsolidadoVendas;
  periodo: Periodo;
}) {
  const sem = consolidado.vendas - consolidado.conciliadas;
  const recorte = rotuloPeriodo(periodo);
  if (!consolidado.vendas) {
    return <p className="leitura">{recorte} · sem vendas BACEN</p>;
  }
  if (sem === 0) {
    return <p className="leitura">{recorte} · todas as vendas conciliadas pelo EDI</p>;
  }
  return (
    <p className="leitura">
      {recorte} · {n(sem)} venda{sem === 1 ? "" : "s"} sem resolução EDI · {consolidado.percentual}% conciliado
    </p>
  );
}

function tomPercentual(percentual: number, vendas: number) {
  if (!vendas || percentual === 100) return undefined;
  return percentual < 80 ? ("erro" as const) : ("aviso" as const);
}

export function BlocoVendas({
  periodo,
  customerId,
  consolidado,
  linhas,
  pendentes,
}: {
  periodo: Periodo;
  customerId?: number;
  consolidado: ConsolidadoVendas;
  linhas: LinhaVenda[];
  pendentes: VendaNaoConciliada[];
}) {
  const excecoes = linhas.filter((l) => l.vendas > 0 && l.percentual < 100).slice(0, 12);
  const hrefVendas = comPeriodo("/vendas", periodo, { customer: customerId });

  return (
    <section className="bloco" id="vendas">
      <h2 className="secao">Vendas</h2>
      <LeituraVendas consolidado={consolidado} periodo={periodo} />
      <section className="kpis kpis-um" aria-label="Conciliação de vendas">
        <Kpi
          ico="pct"
          tom={tomPercentual(consolidado.percentual, consolidado.vendas)}
          label="Conciliadas pelo EDI"
          valor={consolidado.vendas ? `${consolidado.percentual}%` : "—"}
        />
      </section>

      {customerId ? (
        <TabelaNaoConciliadas vendas={pendentes} />
      ) : (
        <section className="painel" aria-label="Vendas sem conciliação">
          <div className="painel-barra">
            <h2 className="painel-titulo">Sem 100% de EDI</h2>
            <span className="painel-count">{excecoes.length} subadquirentes</span>
          </div>
          <div className="tabela-wrap painel-tabela">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Subadquirente</th>
                  <th className="num">Sem resolução</th>
                  <th className="num">EDI</th>
                  <th className="num">Valor</th>
                </tr>
              </thead>
              <tbody>
                {excecoes.length === 0 ? (
                  <tr>
                    <td colSpan={4}>Nenhuma venda pendente de EDI neste recorte.</td>
                  </tr>
                ) : (
                  excecoes.map((l) => (
                    <tr key={l.id} data-tom={l.percentual < 80 ? "erro" : "aviso"}>
                      <td>
                        <Link href={comPeriodo("/vendas", periodo, { customer: l.id }, "nao-conciliadas")}>
                          {l.nome}
                        </Link>
                        <br />
                        <span className="muted">#{l.id}</span>
                      </td>
                      <td className="num">{n(l.vendas - l.conciliadas)}</td>
                      <td className="num">{l.percentual}%</td>
                      <td className="num">{brl(l.valor)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="nota">
        <Link href={hrefVendas}>Abrir vendas</Link>
        {" · "}
        Só bandeiras BACEN, sem PIX. Conciliada quando resolucao_adquirente = 1.
      </p>
    </section>
  );
}
