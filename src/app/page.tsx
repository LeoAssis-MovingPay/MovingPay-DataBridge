import Link from "next/link";
import {
  listarArquivosApi,
  listarArquivosBanco,
  ArquivosApiError,
  type ArquivoApi,
} from "@/lib/arquivos-api";
import { montarDashboardEdi, relativa } from "@/lib/dashboard-edi";
import { DbUnavailableError } from "@/lib/db";
import { diaAnteriorSaoPaulo } from "@/lib/edi";
import { listarSubadquirentes, type Subadquirente } from "@/lib/subadquirentes";
import { AlertaDia } from "@/components/AlertaDia";
import { CardSub, Consolidado, TabelaArquivos, TabelaPendencias } from "@/components/DashboardEdi";
import { GraficosEdi } from "@/components/GraficosEdi";
import { FiltrosEdi } from "@/components/FiltrosEdi";
import { ReprocessarEdi } from "@/components/ReprocessarEdi";
import { contarCandidatosReprocesso } from "@/lib/reprocessar-edi";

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

export default async function Page({ searchParams }: PageProps<"/">) {
  const params = await searchParams;
  const diaParam = typeof params.data === "string" ? params.data : undefined;
  const dia = diaParam && /^\d{4}-\d{2}-\d{2}$/.test(diaParam) ? diaParam : diaAnteriorSaoPaulo();
  const customerParam = typeof params.customer === "string" ? params.customer : undefined;
  const customerId = customerParam && /^\d+$/.test(customerParam) ? Number(customerParam) : undefined;

  let erro: DbUnavailableError | null = null;
  let arquivos: ArquivoApi[] = [];
  let erroApi: ArquivosApiError | null = null;
  let arquivosDoBanco = false;
  let subadquirentes: Subadquirente[] = [];
  let dashboard: Awaited<ReturnType<typeof montarDashboardEdi>> | null = null;

  try {
    subadquirentes = await listarSubadquirentes();
  } catch (e) {
    if (!(e instanceof DbUnavailableError)) throw e;
  }

  try {
    dashboard = await montarDashboardEdi(dia, customerId);
  } catch (e) {
    if (e instanceof DbUnavailableError) erro = e;
    else throw e;
  }

  try {
    arquivos = await listarArquivosApi(dia, customerId);
  } catch (e) {
    if (e instanceof ArquivosApiError) {
      erroApi = e;
      try {
        arquivos = await listarArquivosBanco(dia, customerId);
        arquivosDoBanco = true;
      } catch (banco) {
        if (!(banco instanceof DbUnavailableError)) throw banco;
      }
    } else {
      throw e;
    }
  }

  let previstosErro = 0;
  try {
    previstosErro = await contarCandidatosReprocesso(dia, customerId);
  } catch (e) {
    if (!(e instanceof DbUnavailableError)) throw e;
  }

  const escolhido = customerId ? subadquirentes.find((s) => s.id === customerId) : undefined;
  const agora = new Date();

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <h1>EDI</h1>
          <p className="sub">
            {dia}
            {escolhido ? ` · ${escolhido.nome}` : customerId ? ` · #${customerId}` : ""}
          </p>
        </div>
        <FiltrosEdi dia={dia} customerId={customerId} subadquirentes={subadquirentes} />
      </header>

      {erro ? <PainelBanco erro={erro} /> : null}

      {dashboard ? (
        <>
          {customerId ? null : (
            <AlertaDia
              titulo="precisam de olho neste dia"
              itens={dashboard.cards
                .filter((card) => card.status !== "operacional")
                .map((card) => ({
                  href: `/?data=${dia}&customer=${card.id}#detalhes`,
                  titulo: card.nome,
                  detalhe: card.motivoFalha || card.status,
                  marca: card.motivoFalha || card.status,
                  tom: card.status === "falha" ? ("falha" as const) : ("atencao" as const),
                }))}
            />
          )}
          <Consolidado consolidado={dashboard.consolidado} />
          <GraficosEdi cards={dashboard.cards} consolidado={dashboard.consolidado} dia={dia} />

          {customerId ? (
            dashboard.cards.length === 0 ? (
              <p className="nota">Nenhum vínculo SFTP ativo para este filtro.</p>
            ) : (
              <div className="ficha-wrap">
                {dashboard.cards.map((card) => (
                  <CardSub
                    key={card.id}
                    card={card}
                    dia={dia}
                    atualizacao={relativa(card.ultimaLeitura, agora)}
                  />
                ))}
              </div>
            )
          ) : (
            <p className="nota">
              <Link href={`/subadquirentes?data=${dia}`}>Ver subadquirentes</Link>
            </p>
          )}

          <section className="bloco" id="detalhes">
            <h2 className="secao">Pendências</h2>
            <TabelaPendencias pendencias={dashboard.verificacao.pendencias} />
          </section>
        </>
      ) : null}

      <section className="bloco">
        <h2 className="secao">Arquivos</h2>
        <p className="nota">
          {arquivosDoBanco ? "clientes.arquivos" : "GET /api/v3/arquivos"}
          {erroApi && arquivosDoBanco ? " · API em 401, usando o banco" : ""}.
        </p>
        <ReprocessarEdi dia={dia} customerId={customerId} previstos={previstosErro} />
        {erroApi && !arquivosDoBanco ? (
          <section className="alerta">
            <h2>Sem retorno de arquivos</h2>
            <pre>{erroApi.message}</pre>
          </section>
        ) : (
          <TabelaArquivos arquivos={arquivos} dia={dia} />
        )}
      </section>
    </main>
  );
}
