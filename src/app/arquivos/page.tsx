import Link from "next/link";
import { Matriz } from "@/components/painel/edi";
import { TabelaArquivosEdi } from "@/components/painel/TabelaArquivosEdi";
import { Cabecalho, Cartao, Legenda, Nota } from "@/components/painel/ui";
import { FiltrosEdi } from "@/components/FiltrosEdi";
import { ReprocessarEdi } from "@/components/ReprocessarEdi";
import { listarArquivosDoPeriodo } from "@/lib/arquivos-api";
import { matrizChegada, montarDashboardEdi } from "@/lib/dashboard-edi";
import { DbUnavailableError } from "@/lib/db";
import { n } from "@/lib/format";
import { lerPeriodo, rotuloPeriodo } from "@/lib/periodo";
import { classificarArquivo } from "@/lib/situacao-edi";
import { listarSubadquirentes, type Subadquirente } from "@/lib/subadquirentes";

export const metadata = {
  title: "Arquivos EDI — MovingPay DataBridge",
};

const FAIXA = [
  { id: "concluido", nome: "Concluídos", cor: "var(--ok)" },
  { id: "na_fila", nome: "Na fila", cor: "var(--accent)" },
  { id: "pendente", nome: "Pendentes", cor: "var(--aviso)" },
  { id: "erro", nome: "Com erro", cor: "var(--erro)" },
] as const;

export default async function ArquivosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const periodo = lerPeriodo(params);
  const customerParam = typeof params.customer === "string" ? params.customer : undefined;
  const customerId = customerParam && /^\d+$/.test(customerParam) ? Number(customerParam) : undefined;
  const situacao = typeof params.situacao === "string" ? params.situacao : undefined;

  let erro: DbUnavailableError | null = null;
  let subadquirentes: Subadquirente[] = [];
  let dados: {
    dashboard: Awaited<ReturnType<typeof montarDashboardEdi>>;
    arquivos: Awaited<ReturnType<typeof listarArquivosDoPeriodo>>;
    matriz: Awaited<ReturnType<typeof matrizChegada>>;
  } | null = null;

  try {
    const [subs, dashboard, arquivos, matriz] = await Promise.all([
      listarSubadquirentes(),
      montarDashboardEdi(periodo, customerId),
      listarArquivosDoPeriodo(periodo, customerId),
      matrizChegada(periodo.ate, customerId),
    ]);
    subadquirentes = subs;
    dados = { dashboard, arquivos, matriz };
  } catch (e) {
    if (e instanceof DbUnavailableError) erro = e;
    else throw e;
  }

  const escolhido = customerId ? subadquirentes.find((s) => s.id === customerId) : undefined;
  const contagem: Record<string, number> = { concluido: 0, na_fila: 0, pendente: 0, erro: 0 };
  for (const a of dados?.arquivos.arquivos ?? []) {
    const e = classificarArquivo(a.processado, a.situacao);
    if (e in contagem) contagem[e] += 1;
  }
  const naoChegou = dados?.dashboard.consolidado.ediNaoChegou ?? 0;
  const total = Object.values(contagem).reduce((s, v) => s + v, 0) + naoChegou;
  const segmentos = [...FAIXA.map((f) => ({ ...f, qtd: contagem[f.id] })), { id: "nao", nome: "Não chegou", cor: "var(--aviso-forte)", qtd: naoChegou }].filter(
    (s) => s.qtd > 0,
  );

  return (
    <main className="pagina pn">
      <Cabecalho
        titulo="Arquivos EDI"
        sub={`${rotuloPeriodo(periodo)}${escolhido ? ` · ${escolhido.nome}` : ""}${dados ? ` · ${n(total)} arquivos esperados ou recebidos` : ""}`}
      >
        <FiltrosEdi periodo={periodo} customerId={customerId} subadquirentes={subadquirentes} destino="/arquivos" />
      </Cabecalho>

      {erro ? (
        <section className="alerta">
          <h2>Sem conexão com o replica de produção</h2>
          <pre>{erro.cause instanceof Error ? erro.cause.message : String(erro.cause)}</pre>
        </section>
      ) : null}

      {dados ? (
        <>
          <Cartao titulo="Situação do período" extra={<span className="pn-meta">{n(total)} no total</span>}>
            {total ? (
              <>
                <div className="pn-faixa-dist" aria-hidden="true">
                  {segmentos.map((s) => (
                    <span key={s.id} style={{ flexGrow: s.qtd, background: s.cor }} />
                  ))}
                </div>
                <Legenda
                  itens={segmentos.map((s) => ({
                    cor: s.cor,
                    rotulo: (
                      <>
                        {s.nome} <strong>{n(s.qtd)}</strong> <span className="pn-meta">{Math.round((s.qtd / total) * 100)}%</span>
                      </>
                    ),
                  }))}
                />
              </>
            ) : (
              <p className="pn-vazio">Nenhum arquivo neste recorte.</p>
            )}
          </Cartao>

          <Cartao titulo="Chegada por subadquirente · últimos 14 dias" extra={<span className="pn-meta">clique num dia para ver os arquivos</span>}>
            {dados.dashboard.cards.length ? (
              <Matriz
                matriz={dados.matriz}
                cards={dados.dashboard.cards.map((c) => ({ id: c.id, nome: c.nome }))}
                periodo={periodo}
                hoje={periodo.ate}
              />
            ) : (
              <p className="pn-vazio">Nenhum vínculo SFTP ativo neste recorte.</p>
            )}
          </Cartao>

          <Cartao
            titulo="Arquivos"
            extra={
              <span className="pn-meta">
                {dados.arquivos.doBanco ? "fonte: clientes.arquivos (banco)" : "fonte: GET /api/v3/arquivos"}
                {dados.arquivos.erroApi && dados.arquivos.doBanco ? " · API indisponível" : ""}
              </span>
            }
          >
            <ReprocessarEdi periodo={periodo} customerId={customerId} previstos={dados.dashboard.consolidado.arquivosComErro} />
            <TabelaArquivosEdi
              arquivos={dados.arquivos.arquivos}
              periodo={periodo}
              customerId={customerId}
              situacaoInicial={situacao}
              reprocessarDisponivel={!dados.arquivos.doBanco}
            />
          </Cartao>

          <Nota>
            Atrasos e pendências de cada subadquirente ficam na <Link href="/">Visão geral</Link>; a saúde da API e do certificado, no{" "}
            <Link href="/monitoramento">Monitoramento</Link>.
          </Nota>
        </>
      ) : null}
    </main>
  );
}
