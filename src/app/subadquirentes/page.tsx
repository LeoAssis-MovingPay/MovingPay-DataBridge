import Link from "next/link";
import { GradeSubadquirentes } from "@/components/painel/GradeSubadquirentes";
import { FitaDias, NOME_STATUS, TOM_STATUS } from "@/components/painel/edi";
import { Cabecalho, Pilula } from "@/components/painel/ui";
import { FiltrosEdi } from "@/components/FiltrosEdi";
import { listarArquivosDoPeriodo } from "@/lib/arquivos-api";
import { matrizChegada, montarDashboardEdi, type CardSubadquirente, type MatrizChegada } from "@/lib/dashboard-edi";
import { DbUnavailableError } from "@/lib/db";
import { comPeriodo, lerPeriodo, rotuloPeriodo, type Periodo } from "@/lib/periodo";
import { classificarArquivo, rotuloSituacao } from "@/lib/situacao-edi";

export const metadata = {
  title: "Subadquirentes — MovingPay DataBridge",
};

const TOM_ARQ = { concluido: "ok", erro: "erro", na_fila: "info", pendente: "aviso", vazio: "neutro" } as const;

async function Detalhe({ card, periodo, matriz }: { card: CardSubadquirente; periodo: Periodo; matriz: MatrizChegada }) {
  let arquivos: Awaited<ReturnType<typeof listarArquivosDoPeriodo>>["arquivos"] = [];
  try {
    arquivos = (await listarArquivosDoPeriodo(periodo, card.id)).arquivos;
  } catch {
    arquivos = [];
  }
  const recentes = [...arquivos].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 8);
  return (
    <aside className="pn-detalhe" aria-label={`Detalhe de ${card.nome}`}>
      <div className="pn-detalhe-topo">
        <div>
          <h2>{card.nome}</h2>
          <span className="pn-meta">customer #{card.id}</span>
        </div>
        <Pilula tom={TOM_STATUS[card.status]}>{NOME_STATUS[card.status]}</Pilula>
      </div>
      {card.motivoFalha ? (
        <p className="pn-detalhe-motivo" data-tom={TOM_STATUS[card.status]}>
          {card.motivoFalha}
        </p>
      ) : null}
      <div className="pn-mini">
        <div>
          <span>Concluídos</span>
          <strong>{card.ediConcluidos}</strong>
        </div>
        <div>
          <span>Com erro</span>
          <strong data-tom={card.ediComErro ? "erro" : undefined}>{card.ediComErro}</strong>
        </div>
        <div>
          <span>Não chegou</span>
          <strong data-tom={card.ediNaoChegou ? "aviso" : undefined}>{card.ediNaoChegou}</strong>
        </div>
      </div>
      <div>
        <h3>Últimos 14 dias</h3>
        <FitaDias celulas={matriz.porId[card.id] ?? []} />
      </div>
      <div>
        <h3>Arquivos do período</h3>
        {recentes.length ? (
          <ol className="pn-linha-tempo">
            {recentes.map((a) => {
              const e = classificarArquivo(a.processado, a.situacao);
              return (
                <li key={a.id} data-tom={TOM_ARQ[e]}>
                  <span className="pn-meta pn-mono">
                    {String(a.createdAt ?? "").slice(11, 16)} · {a.arquivo || a.referencia}
                  </span>
                  <span>{rotuloSituacao(a.situacao) || e}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="pn-vazio">Nenhum arquivo neste período.</p>
        )}
      </div>
      <div className="pn-detalhe-acoes">
        <Link href={comPeriodo("/arquivos", periodo, { customer: card.id })} className="pn-botao pn-botao-primario">
          Ver arquivos
        </Link>
        <Link href={comPeriodo("/vendas", periodo, { customer: card.id })} className="pn-botao">
          Ver vendas
        </Link>
      </div>
    </aside>
  );
}

export default async function SubadquirentesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const periodo = lerPeriodo(params);
  const customerParam = typeof params.customer === "string" ? params.customer : undefined;
  const selecionado = customerParam && /^\d+$/.test(customerParam) ? Number(customerParam) : undefined;

  let erro: DbUnavailableError | null = null;
  let dashboard: Awaited<ReturnType<typeof montarDashboardEdi>> | null = null;
  let matriz: MatrizChegada | null = null;
  try {
    [dashboard, matriz] = await Promise.all([montarDashboardEdi(periodo), matrizChegada(periodo.ate)]);
  } catch (e) {
    if (e instanceof DbUnavailableError) erro = e;
    else throw e;
  }

  const card = selecionado ? dashboard?.cards.find((c) => c.id === selecionado) : undefined;
  const ruins = dashboard?.cards.filter((c) => c.status !== "operacional").length ?? 0;

  return (
    <main className="pagina pn">
      <Cabecalho
        titulo="Subadquirentes"
        sub={`${rotuloPeriodo(periodo)}${dashboard ? ` · ${dashboard.cards.length} com vínculo SFTP ativo · ${ruins} precisam de atenção` : ""}`}
      >
        <FiltrosEdi periodo={periodo} destino="/subadquirentes" />
      </Cabecalho>

      {erro ? (
        <section className="alerta">
          <h2>Sem conexão com o replica de produção</h2>
          <pre>{erro.cause instanceof Error ? erro.cause.message : String(erro.cause)}</pre>
        </section>
      ) : null}

      {dashboard && matriz ? (
        dashboard.cards.length === 0 ? (
          <p className="pn-vazio">Nenhum vínculo SFTP ativo neste recorte.</p>
        ) : (
          <div className="pn-com-detalhe">
            <GradeSubadquirentes cards={dashboard.cards} fitas={matriz.porId} periodo={periodo} selecionado={selecionado} />
            {card ? (
              <Detalhe card={card} periodo={periodo} matriz={matriz} />
            ) : (
              <aside className="pn-detalhe pn-detalhe-vazio">
                <p>Clique num subadquirente para ver o detalhe: o problema, os números do período, os últimos 14 dias e os arquivos.</p>
              </aside>
            )}
          </div>
        )
      ) : null}
    </main>
  );
}
