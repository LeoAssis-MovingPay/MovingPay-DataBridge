import Link from "next/link";
import { listarArquivosDoPeriodo, type ArquivoApi } from "@/lib/arquivos-api";
import { montarDashboardEdi, relativa } from "@/lib/dashboard-edi";
import { DbUnavailableError } from "@/lib/db";
import { comPeriodo, lerPeriodo, rotuloPeriodo } from "@/lib/periodo";
import { listarSubadquirentes, type Subadquirente } from "@/lib/subadquirentes";
import { AlertaDia } from "@/components/AlertaDia";
import { BlocoVendas } from "@/components/BlocoVendas";
import { CardSub, ChegadaEdi, Consolidado, LeituraDia, TabelaArquivos, TabelaAtrasos, TabelaExcecao, TabelaPendencias } from "@/components/DashboardEdi";
import { GraficosEdi } from "@/components/GraficosEdi";
import { FiltrosEdi } from "@/components/FiltrosEdi";
import { ReprocessarEdi } from "@/components/ReprocessarEdi";
import { listarNaoConciliadas, montarVendas, type VendaNaoConciliada } from "@/lib/vendas";

export const metadata = {
  title: "Dashboard EDI — MovingPay DataBridge",
};

function PainelBanco({ erro }: { erro: DbUnavailableError }) {
  const detalhe = erro.cause instanceof Error ? erro.cause.message : String(erro.cause);
  const acessoNegado = /access denied/i.test(detalhe);
  const ipCliente = detalhe.match(/@'([^']+)'/)?.[1];

  return (
    <section className="alerta">
      <h2>Sem conexão com o replica de produção</h2>
      {acessoNegado ? (
        <p>
          O MySQL recusou o usuário
          {ipCliente ? (
            <>
              {" "}
              a partir de <code>{ipCliente}</code>
            </>
          ) : null}
          . Vínculos e arquivos vão no banco de autenticação.
        </p>
      ) : (
        <p>
          Preencha as variáveis <code>EDI_DB_AUTH_*</code> no <code>.env.local</code> e reinicie o next.
        </p>
      )}
      <pre>{detalhe}</pre>
    </section>
  );
}

async function seguro<T>(p: Promise<T>, fallback: T): Promise<{ valor: T; erro: DbUnavailableError | null }> {
  try {
    return { valor: await p, erro: null };
  } catch (e) {
    if (e instanceof DbUnavailableError) return { valor: fallback, erro: e };
    throw e;
  }
}

export default async function Page({ searchParams }: PageProps<"/">) {
  const params = await searchParams;
  const periodo = lerPeriodo(params);
  const customerParam = typeof params.customer === "string" ? params.customer : undefined;
  const customerId = customerParam && /^\d+$/.test(customerParam) ? Number(customerParam) : undefined;

  const [subsR, dashR, arqsR, vendasR, pendentesR] = await Promise.all([
    seguro(listarSubadquirentes(), [] as Subadquirente[]),
    seguro(montarDashboardEdi(periodo, customerId), null),
    seguro(listarArquivosDoPeriodo(periodo, customerId), {
      arquivos: [] as ArquivoApi[],
      doBanco: true,
      erroApi: null,
    }),
    seguro(montarVendas({ periodo, customerId }), null),
    seguro(
      customerId ? listarNaoConciliadas({ periodo, customerId }) : Promise.resolve([] as VendaNaoConciliada[]),
      [] as VendaNaoConciliada[],
    ),
  ]);

  const erro = dashR.erro ?? subsR.erro ?? arqsR.erro;
  const subadquirentes = subsR.valor;
  const dashboard = dashR.valor;
  const { arquivos, doBanco: arquivosDoBanco, erroApi } = arqsR.valor;
  const previstosErro = dashboard?.consolidado.arquivosComErro ?? 0;

  const escolhido = customerId ? subadquirentes.find((s) => s.id === customerId) : undefined;
  const agora = new Date();

  return (
    <main className="pagina">
      <header className="topo">
        <div className="topo-titulo">
          <h1>EDI</h1>
          {dashboard ? (
            <LeituraDia consolidado={dashboard.consolidado} periodo={periodo} />
          ) : (
            <p className="sub">
              {rotuloPeriodo(periodo)}
              {escolhido ? ` · ${escolhido.nome}` : customerId ? ` · #${customerId}` : ""}
            </p>
          )}
        </div>
        <FiltrosEdi periodo={periodo} customerId={customerId} subadquirentes={subadquirentes} />
      </header>

      {erro ? <PainelBanco erro={erro} /> : null}

      {dashboard ? (
        <>
          {customerId ? null : (
            <AlertaDia
              titulo="precisam de olho neste recorte"
              itens={dashboard.cards
                .filter((card) => card.status !== "operacional")
                .map((card) => ({
                  href: comPeriodo("/", periodo, { customer: card.id }, "atrasos"),
                  titulo: card.nome,
                  detalhe: card.motivoFalha || card.status,
                  marca: card.motivoFalha || card.status,
                  tom: card.status === "falha" ? ("falha" as const) : ("atencao" as const),
                }))}
            />
          )}
          <Consolidado consolidado={dashboard.consolidado} />
          <ChegadaEdi consolidado={dashboard.consolidado} />
          <TabelaAtrasos atrasos={dashboard.atrasos} periodo={periodo} />
          <GraficosEdi serie={dashboard.serie} periodo={periodo} />
          {customerId ? null : <TabelaExcecao cards={dashboard.cards} periodo={periodo} />}

          {customerId ? (
            dashboard.cards.length === 0 ? (
              <p className="nota">Nenhum vínculo SFTP ativo para este filtro.</p>
            ) : (
              <div className="ficha-wrap">
                {dashboard.cards.map((card) => (
                  <CardSub
                    key={card.id}
                    card={card}
                    periodo={periodo}
                    atualizacao={relativa(card.ultimaLeitura, agora)}
                  />
                ))}
              </div>
            )
          ) : (
            <p className="nota">
              <Link href={comPeriodo("/subadquirentes", periodo)}>Ver subadquirentes</Link>
            </p>
          )}

          <TabelaPendencias pendencias={dashboard.verificacao.pendencias} periodo={periodo} />
        </>
      ) : null}

      {vendasR.valor ? (
        <BlocoVendas
          periodo={periodo}
          customerId={customerId}
          consolidado={vendasR.valor.consolidado}
          linhas={vendasR.valor.linhas}
          pendentes={pendentesR.valor}
        />
      ) : null}

      <section className="bloco">
        <h2 className="secao">Arquivos</h2>
        <p className="nota">
          {arquivosDoBanco ? "clientes.arquivos" : "GET /api/v3/arquivos"}
          {erroApi && arquivosDoBanco ? " · API em 401, usando o banco" : ""}.
        </p>
        <ReprocessarEdi periodo={periodo} customerId={customerId} previstos={previstosErro} />
        {erroApi && !arquivosDoBanco ? (
          <section className="alerta">
            <h2>Sem retorno de arquivos</h2>
            <pre>{erroApi.message}</pre>
          </section>
        ) : (
          <TabelaArquivos arquivos={arquivos} periodo={periodo} />
        )}
      </section>
    </main>
  );
}
