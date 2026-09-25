import Link from "next/link";
import { AlertaDia } from "@/components/AlertaDia";
import { LeituraVendas } from "@/components/BlocoVendas";
import { Kpi } from "@/components/DashboardEdi";
import { FiltrosVendas } from "@/components/FiltrosVendas";
import { ListaVendas } from "@/components/ListaVendas";
import { TabelaNaoConciliadas } from "@/components/TabelaNaoConciliadas";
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
  const alertas = (painel?.linhas ?? [])
    .filter((l) => l.vendas > 0 && l.percentual < 80)
    .map((l) => ({
      href: comPeriodo("/vendas", periodo, { customer: l.id }, "nao-conciliadas"),
      titulo: l.nome,
      detalhe: `${n(l.vendas - l.conciliadas)} sem resolução`,
      marca: `${l.percentual}%`,
      tom: l.percentual < 50 ? ("falha" as const) : ("atencao" as const),
    }));

  return (
    <main className="pagina">
      <header className="topo">
        <div className="topo-titulo">
          <h1>Vendas</h1>
          {c ? (
            <LeituraVendas consolidado={c} periodo={periodo} />
          ) : (
            <p className="sub">
              {rotuloPeriodo(periodo)}
              {escolhida ? ` · ${escolhida.nome}` : ""}
            </p>
          )}
        </div>
        <FiltrosVendas
          periodo={periodo}
          customerId={customerId}
          codigoAdquirente={codigoAdquirente}
          bandeira={bandeira}
          subadquirentes={painel?.subadquirentes ?? []}
          adquirentes={adquirentes}
          bandeiras={bandeiras}
        />
      </header>

      {erro ? (
        <section className="alerta">
          <h2>Sem conexão com o replica de produção</h2>
          <pre>{detalhe}</pre>
        </section>
      ) : null}

      {customerId ? (
        <p className="nota">
          <Link href={comPeriodo("/vendas", periodo)}>Todas as subadquirentes</Link>
        </p>
      ) : (
        <AlertaDia titulo="com conciliação EDI abaixo de 80%" itens={alertas} />
      )}

      {c ? (
        <>
          <section className="kpis" aria-label="Consolidado de vendas">
            <Kpi ico="docs" label="Subadquirentes" valor={n(c.subadquirentes)} />
            <Kpi ico="docs" label="Vendas" valor={n(c.vendas)} />
            <Kpi ico="ok" label="Conciliadas" valor={n(c.conciliadas)} />
            <Kpi
              ico="pct"
              tom={c.vendas > 0 && c.percentual < 100 ? (c.percentual < 80 ? "erro" : "aviso") : undefined}
              label="EDI"
              valor={`${c.percentual}%`}
            />
            <Kpi ico="money" label="Valor" valor={brl(c.valor)} />
          </section>
        </>
      ) : null}

      {customerId ? (
        <TabelaNaoConciliadas vendas={pendentes} />
      ) : painel ? (
        painel.linhas.length === 0 ? (
          <p className="nota">Nenhuma subadquirente neste filtro.</p>
        ) : (
          <ListaVendas
            linhas={painel.linhas}
            periodo={periodo}
            codigoAdquirente={codigoAdquirente}
            bandeira={bandeira}
          />
        )
      ) : null}

      <p className="nota">
        Vendas aprovadas no dia da transação, só bandeiras da lista BACEN (Visa, Mastercard, Elo, Hipercard, Amex,
        Cabal, Diners, JCB, Discover e equivalentes). PIX e demais bandeiras ficam de fora. Conciliada pelo EDI quando
        a resolução da adquirente é 1. O detalhe lista até 200 vendas pendentes, da maior para a menor.
      </p>
    </main>
  );
}
