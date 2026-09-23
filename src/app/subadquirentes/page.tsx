import { AlertaDia } from "@/components/AlertaDia";
import { ChegadaEdi, Consolidado, LeituraDia, TabelaAtrasos, TabelaExcecao } from "@/components/DashboardEdi";
import { GraficosEdi } from "@/components/GraficosEdi";
import { FiltrosEdi } from "@/components/FiltrosEdi";
import { ListaSubadquirentes } from "@/components/ListaSubadquirentes";
import { montarDashboardEdi } from "@/lib/dashboard-edi";
import { DbUnavailableError } from "@/lib/db";
import { diaAnteriorSaoPaulo } from "@/lib/edi";

export const metadata = {
  title: "Subadquirentes — MovingPay DataBridge",
};

export default async function SubadquirentesPage({ searchParams }: PageProps<"/subadquirentes">) {
  const params = await searchParams;
  const diaParam = typeof params.data === "string" ? params.data : undefined;
  const dia = diaParam && /^\d{4}-\d{2}-\d{2}$/.test(diaParam) ? diaParam : diaAnteriorSaoPaulo();

  let erro: DbUnavailableError | null = null;
  let dashboard: Awaited<ReturnType<typeof montarDashboardEdi>> | null = null;

  try {
    dashboard = await montarDashboardEdi(dia);
  } catch (e) {
    if (e instanceof DbUnavailableError) erro = e;
    else throw e;
  }

  const detalhe = erro?.cause instanceof Error ? erro.cause.message : erro ? String(erro.cause) : "";

  return (
    <main className="pagina">
      <header className="topo">
        <div className="topo-titulo">
          <h1>Subadquirentes</h1>
          {dashboard ? <LeituraDia consolidado={dashboard.consolidado} /> : null}
        </div>
        <FiltrosEdi dia={dia} destino="/subadquirentes" />
      </header>

      {erro ? (
        <section className="alerta">
          <h2>Sem conexão com o replica de produção</h2>
          <pre>{detalhe}</pre>
        </section>
      ) : null}

      {dashboard ? (
        <>
          <AlertaDia
            titulo="com falha ou EDI em falta"
            itens={dashboard.cards
              .filter((card) => card.status !== "operacional")
              .map((card) => ({
                href: `/?data=${dia}&customer=${card.id}#atrasos`,
                titulo: card.nome,
                detalhe: card.motivoFalha || card.status,
                marca: card.motivoFalha || card.status,
                tom: card.status === "falha" ? ("falha" as const) : ("atencao" as const),
              }))}
          />
          <Consolidado consolidado={dashboard.consolidado} compacto />
          <ChegadaEdi consolidado={dashboard.consolidado} />
          <TabelaAtrasos atrasos={dashboard.atrasos} dia={dia} />
          <GraficosEdi serie={dashboard.serie7d} dia={dia} />
          <TabelaExcecao cards={dashboard.cards} dia={dia} />
          {dashboard.cards.length === 0 ? (
            <p className="nota">Nenhum vínculo SFTP ativo neste dia.</p>
          ) : (
            <ListaSubadquirentes cards={dashboard.cards} dia={dia} />
          )}
        </>
      ) : null}
    </main>
  );
}
