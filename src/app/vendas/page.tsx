import Link from "next/link";
import { NaoConciliadas } from "@/components/painel/NaoConciliadas";
import { Cabecalho, Cartao, KpiCard, Kpis, Nota } from "@/components/painel/ui";
import { BarrasBandeira, LinhaConciliacao, RankingConciliacao } from "@/components/painel/vendas";
import { FiltrosVendas } from "@/components/FiltrosVendas";
import { DbUnavailableError } from "@/lib/db";
import { comPeriodo, lerPeriodo, rotuloPeriodo } from "@/lib/periodo";
import { ehBandeiraBacen } from "@/lib/bandeiras-bacen";
import {
  brl,
  listarAdquirentesParametro,
  listarBandeiras,
  listarNaoConciliadas,
  montarVendas,
  type OpcaoFiltro,
} from "@/lib/vendas";

export const metadata = {
  title: "Vendas — MovingPay DataBridge",
};

function n(valor: number) {
  return valor.toLocaleString("pt-BR");
}

export default async function VendasPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const periodo = lerPeriodo(params);
  const customerParam = typeof params.customer === "string" ? params.customer : undefined;
  const customerId = customerParam && /^\d+$/.test(customerParam) ? Number(customerParam) : undefined;
  const codigoAdquirente =
    typeof params.adquirente === "string" && params.adquirente.trim() ? params.adquirente.trim() : undefined;
  const bandeiraParam = typeof params.bandeira === "string" && params.bandeira.trim() ? params.bandeira.trim() : undefined;
  const bandeira = bandeiraParam && ehBandeiraBacen(bandeiraParam) ? bandeiraParam : undefined;
  const filtro = { periodo, customerId, codigoAdquirente, bandeira };

  let erro: DbUnavailableError | null = null;
  let painel: Awaited<ReturnType<typeof montarVendas>> | null = null;
  let pendentes: Awaited<ReturnType<typeof listarNaoConciliadas>> = [];
  let adquirentes: Awaited<ReturnType<typeof listarAdquirentesParametro>> = [];
  let bandeiras: Awaited<ReturnType<typeof listarBandeiras>> = [];

  try {
    const [painelR, catalogos, pendentesR] = await Promise.all([
      montarVendas(filtro),
      Promise.all([listarAdquirentesParametro(), listarBandeiras()]).catch((): [OpcaoFiltro[], OpcaoFiltro[]] => [[], []]),
      customerId ? listarNaoConciliadas(filtro) : Promise.resolve([]),
    ]);
    painel = painelR;
    adquirentes = catalogos[0];
    bandeiras = catalogos[1];
    pendentes = pendentesR;
  } catch (e) {
    if (e instanceof DbUnavailableError) erro = e;
    else throw e;
  }

  const detalhe = erro?.cause instanceof Error ? erro.cause.message : erro ? String(erro.cause) : "";
  const c = painel?.consolidado;
  const escolhida = customerId ? painel?.linhas[0] : undefined;
  const base = { customer: customerId, adquirente: codigoAdquirente, bandeira };
  const baixos = (painel?.linhas ?? []).filter((l) => l.vendas > 0 && l.percentual < 80).length;
  const pendente = c ? c.valor - c.valorConciliado : 0;

  return (
    <main className="pagina pn">
      <Cabecalho titulo="Vendas" sub={`Conciliação das vendas com o EDI · ${rotuloPeriodo(periodo)}${escolhida ? ` · ${escolhida.nome}` : ""}`}>
        <FiltrosVendas
          periodo={periodo}
          customerId={customerId}
          codigoAdquirente={codigoAdquirente}
          bandeira={bandeira}
          subadquirentes={painel?.subadquirentes ?? []}
          adquirentes={adquirentes}
          bandeiras={bandeiras}
        />
      </Cabecalho>

      {erro ? (
        <section className="alerta">
          <h2>Sem conexão com o replica de produção</h2>
          <pre>{detalhe}</pre>
        </section>
      ) : null}

      {c && painel ? (
        <>
          <Kpis>
            <KpiCard rotulo="Vendas" valor={n(c.vendas)} sub={`${n(c.subadquirentes)} subadquirente(s)`} />
            <KpiCard
              rotulo="Conciliadas"
              valor={`${c.percentual}%`}
              tom={c.vendas === 0 ? "neutro" : c.percentual < 80 ? "erro" : c.percentual < 100 ? "aviso" : "ok"}
              sub={`${n(c.conciliadas)} vendas`}
            />
            <KpiCard rotulo="Valor transacionado" valor={brl(c.valor)} sub={`${brl(c.valorConciliado)} conciliado`} />
            <KpiCard rotulo="Não conciliado" valor={brl(pendente)} tom={pendente > 0 ? "aviso" : "neutro"} sub={`${n(c.vendas - c.conciliadas)} vendas`} />
            {customerId ? null : <KpiCard rotulo="Abaixo de 80%" valor={n(baixos)} tom={baixos ? "erro" : "neutro"} sub="subadquirentes" />}
          </Kpis>

          <div className="pn-duas">
            <Cartao titulo="% conciliado por dia" className="pn-largo">
              <LinhaConciliacao dias={painel.porDia} />
            </Cartao>
            <Cartao titulo="Por bandeira" extra={<span className="pn-meta">valor · % conciliado</span>}>
              <BarrasBandeira bandeiras={painel.porBandeira} periodo={periodo} base={{ customer: customerId, adquirente: codigoAdquirente }} />
            </Cartao>
          </div>

          {customerId ? (
            <Cartao
              titulo="Vendas não conciliadas"
              id="nao-conciliadas"
              extra={<Link href={comPeriodo("/vendas", periodo, { adquirente: codigoAdquirente, bandeira })}>Todas as subadquirentes</Link>}
            >
              <NaoConciliadas vendas={pendentes} />
            </Cartao>
          ) : (
            <Cartao titulo="Conciliação por subadquirente" extra={<span className="pn-meta">pior primeiro · linha = 80% · clique para ver as pendentes</span>}>
              <RankingConciliacao linhas={painel.linhas} periodo={periodo} base={base} />
            </Cartao>
          )}
        </>
      ) : null}

      <Nota>
        Vendas aprovadas no dia da transação, só bandeiras da lista BACEN (Visa, Mastercard, Elo, Hipercard, Amex, Cabal, Diners, JCB, Discover e
        equivalentes). PIX e demais bandeiras ficam de fora. Conciliada pelo EDI quando a resolução da adquirente é 1.
      </Nota>
    </main>
  );
}
