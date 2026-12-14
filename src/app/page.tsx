import Link from "next/link";
import { BarrasDias, PrecisaAtencao } from "@/components/painel/edi";
import { FaixaSistema } from "@/components/painel/FaixaSistema";
import { Cabecalho, Cartao, KpiCard, Kpis } from "@/components/painel/ui";
import { TabelaAtrasos, TabelaPendencias } from "@/components/DashboardEdi";
import { FiltrosEdi } from "@/components/FiltrosEdi";
import { montarDashboardEdi } from "@/lib/dashboard-edi";
import { DbUnavailableError } from "@/lib/db";
import { n } from "@/lib/format";
import { comPeriodo, lerPeriodo, rotuloPeriodo } from "@/lib/periodo";
import { listarSubadquirentes, type Subadquirente } from "@/lib/subadquirentes";

export const metadata = {
  title: "Visão geral — MovingPay DataBridge",
};

function PainelBanco({ erro }: { erro: DbUnavailableError }) {
  const detalhe = erro.cause instanceof Error ? erro.cause.message : String(erro.cause);
  const acessoNegado = /access denied/i.test(detalhe);
  return (
    <section className="alerta">
      <h2>Sem conexão com o replica de produção</h2>
      <p>
        {acessoNegado
          ? "O banco recusou o usuário (Warpgate). Confira usuário, alvo e senha no .env."
          : "O banco não respondeu. Veja os detalhes no Monitoramento."}{" "}
        <Link href="/monitoramento">Abrir monitoramento</Link>
      </p>
      <pre>{detalhe}</pre>
    </section>
  );
}

function pct(parte: number, total: number) {
  return total ? Math.round((parte / total) * 100) : 0;
}

export default async function Page({ searchParams }: PageProps<"/">) {
  const params = await searchParams;
  const periodo = lerPeriodo(params);
  const customerParam = typeof params.customer === "string" ? params.customer : undefined;
  const customerId = customerParam && /^\d+$/.test(customerParam) ? Number(customerParam) : undefined;

  let erro: DbUnavailableError | null = null;
  let subadquirentes: Subadquirente[] = [];
  let dashboard: Awaited<ReturnType<typeof montarDashboardEdi>> | null = null;
  try {
    [subadquirentes, dashboard] = await Promise.all([listarSubadquirentes(), montarDashboardEdi(periodo, customerId)]);
  } catch (e) {
    if (e instanceof DbUnavailableError) erro = e;
    else throw e;
  }

  const escolhido = customerId ? subadquirentes.find((s) => s.id === customerId) : undefined;
  const c = dashboard?.consolidado;
  const andamento = c ? c.ediNaFila + c.ediPendentes : 0;

  return (
    <main className="pagina pn">
      <Cabecalho titulo="Visão geral" sub={`EDI de ${rotuloPeriodo(periodo)}${escolhido ? ` · ${escolhido.nome}` : " · todos os subadquirentes"}`}>
        <FiltrosEdi periodo={periodo} customerId={customerId} subadquirentes={subadquirentes} />
      </Cabecalho>

      <FaixaSistema />

      {erro ? <PainelBanco erro={erro} /> : null}

      {c && dashboard ? (
        <>
          <Kpis>
            <KpiCard rotulo="EDI esperados" valor={n(c.ediEsperados)} sub={`${n(c.subadquirentes)} subadquirentes`} />
            <KpiCard
              rotulo="Concluídos"
              valor={n(c.ediConcluidos)}
              tom="ok"
              sub={`${pct(c.ediConcluidos, c.ediEsperados)}%${c.vsOntem.concluidos ? ` · ${c.vsOntem.concluidos > 0 ? "+" : ""}${c.vsOntem.concluidos} vs dia anterior` : ""}`}
            />
            <KpiCard rotulo="Na fila / processando" valor={n(andamento)} sub={c.travados ? `${c.travados} travado(s)` : "andando normal"} tom={c.travados ? "aviso" : "neutro"} />
            <KpiCard
              rotulo="Com erro"
              valor={n(c.ediComErro)}
              tom={c.ediComErro ? "erro" : "neutro"}
              sub={c.ediComErro ? "prontos para reprocessar" : "nenhum"}
              href={comPeriodo("/arquivos", periodo, { customer: customerId, situacao: "erro" })}
            />
            <KpiCard
              rotulo="Não chegou"
              valor={n(c.ediNaoChegou)}
              tom={c.ediNaoChegou ? "aviso" : "neutro"}
              sub={c.ediNaoChegou ? "veja os atrasos abaixo" : "tudo chegou"}
            />
          </Kpis>

          <div className="pn-duas">
            <Cartao
              titulo="Precisa de atenção"
              extra={<span className="pn-meta">{dashboard.cards.filter((x) => x.status !== "operacional").length} de {dashboard.cards.length}</span>}
            >
              <PrecisaAtencao cards={dashboard.cards} periodo={periodo} />
              <Link href={comPeriodo("/subadquirentes", periodo)} className="pn-link">
                Ver todos os subadquirentes →
              </Link>
            </Cartao>
            <Cartao titulo={dashboard.serie.length > 7 ? "Arquivos por dia" : "Últimos 7 dias"} className="pn-largo">
              <BarrasDias serie={dashboard.serie} hoje={periodo.ate} />
            </Cartao>
          </div>

          <TabelaAtrasos atrasos={dashboard.atrasos} periodo={periodo} />
          <TabelaPendencias pendencias={dashboard.verificacao.pendencias} periodo={periodo} />

          <p className="pn-nota">
            <Link href={comPeriodo("/arquivos", periodo, { customer: customerId })}>Abrir Arquivos EDI →</Link> para a lista completa, a matriz de
            chegada e o reprocessamento.
          </p>
        </>
      ) : null}
    </main>
  );
}
