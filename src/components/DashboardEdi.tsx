import Link from "next/link";
import type { ArquivoApi } from "@/lib/arquivos-api";
import { ReprocessarUm } from "@/components/ReprocessarEdi";
import type { AtrasoEdi, TipoAtraso } from "@/lib/atrasos-edi";
import type { CardSubadquirente, ConsolidadoEdi, StatusCard } from "@/lib/dashboard-edi";
import { delta, diaBr, n, quandoBr } from "@/lib/format";
import { comPeriodo, ehDiaUnico, rotuloPeriodo, type Periodo } from "@/lib/periodo";
import { arquivoComErro, rotuloSituacao } from "@/lib/situacao-edi";
import type { EstadoEdi, PendenciaCliente } from "@/lib/verificar-edi";

const ROTULO: Record<StatusCard, string> = {
  operacional: "Ok",
  atencao: "Atenção",
  falha: "Falha",
};

export function Kpi({
  label,
  valor,
  tom,
  ico,
  variacao,
  variacaoTom,
}: {
  label: string;
  valor: string;
  tom?: "ok" | "aviso" | "erro";
  ico: "docs" | "ok" | "aviso" | "erro" | "pct" | "money";
  variacao?: number;
  variacaoTom?: "ok" | "aviso" | "erro";
}) {
  return (
    <article className="kpi" data-tom={tom}>
      <div>
        <span>
          {label}
          {variacao != null && variacao !== 0 ? (
            <>
              {" "}
              <em className="kpi-delta" data-tom={variacaoTom}>
                {delta(variacao)} vs ontem
              </em>
            </>
          ) : null}
        </span>
        <strong>{valor}</strong>
      </div>
      <span className="kpi-ico" data-ico={ico} aria-hidden="true" />
    </article>
  );
}

export function LeituraDia({ consolidado, periodo }: { consolidado: ConsolidadoEdi; periodo: Periodo }) {
  const escopo = ehDiaUnico(periodo) ? "neste horário" : "no período";
  const partes: string[] = [rotuloPeriodo(periodo)];
  if (consolidado.falhas) partes.push(`${n(consolidado.falhas)} sub com falha`);
  if (consolidado.atencao) partes.push(`${n(consolidado.atencao)} em atenção`);
  const atrasos = consolidado.pendentes + consolidado.travados;
  if (atrasos) partes.push(`${n(atrasos)} atraso${atrasos === 1 ? "" : "s"} ${escopo}`);
  const naFila = consolidado.ediNaFila + consolidado.ediPendentes;
  if (naFila) partes.push(`${n(naFila)} EDI na fila`);
  if (consolidado.ediComErro) partes.push(`${n(consolidado.ediComErro)} EDI com erro`);
  if (consolidado.arquivosComErro) partes.push(`${n(consolidado.arquivosComErro)} arquivo com erro`);
  if (partes.length === 1) partes.push(`Nada crítico ${escopo}`);

  return <p className="leitura">{partes.join(" · ")}</p>;
}

/**
 * Abre o total de EDI esperado por estado. Sem isso o painel mostra só o total
 * e a operação não distingue quem concluiu de quem está na fila ou não chegou.
 */
export function ChegadaEdi({ consolidado }: { consolidado: ConsolidadoEdi }) {
  const itens: { label: string; valor: number; tom?: "ok" | "aviso" | "erro" }[] = [
    { label: "EDI esperados", valor: consolidado.ediEsperados },
    { label: "Concluídos", valor: consolidado.ediConcluidos, tom: consolidado.ediConcluidos > 0 ? "ok" : undefined },
    { label: "Na fila", valor: consolidado.ediNaFila, tom: consolidado.ediNaFila > 0 ? "aviso" : undefined },
    { label: "Pendentes", valor: consolidado.ediPendentes, tom: consolidado.ediPendentes > 0 ? "aviso" : undefined },
    { label: "Com erro", valor: consolidado.ediComErro, tom: consolidado.ediComErro > 0 ? "erro" : undefined },
    { label: "Não chegou", valor: consolidado.ediNaoChegou, tom: consolidado.ediNaoChegou > 0 ? "aviso" : undefined },
  ];

  return (
    <section aria-label="EDI esperados por estado">
      <dl className="faixa">
        {itens.map((item) => (
          <div key={item.label} data-tom={item.tom}>
            <dt>{item.label}</dt>
            <dd data-tom={item.tom}>{n(item.valor)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Consolidado({
  consolidado,
  compacto = false,
}: {
  consolidado: ConsolidadoEdi;
  compacto?: boolean;
}) {
  return (
    <section className="kpis" aria-label="Consolidado">
      <Kpi ico="docs" label="Subs no mural" valor={n(consolidado.subadquirentes)} />
      <Kpi
        ico="erro"
        tom={consolidado.falhas > 0 ? "erro" : undefined}
        label="Subs com falha"
        valor={n(consolidado.falhas)}
      />
      <Kpi
        ico="aviso"
        tom={consolidado.atencao > 0 ? "aviso" : undefined}
        label="Subs em atenção"
        valor={n(consolidado.atencao)}
      />
      <Kpi ico="pct" label="Arquivos ok" valor={`${consolidado.taxaSucesso}%`} />
      <Kpi
        ico="aviso"
        tom={consolidado.pendentes > 0 ? "aviso" : undefined}
        label="EDI em atraso"
        valor={n(consolidado.pendentes)}
      />
      <Kpi
        ico="aviso"
        tom={consolidado.travados > 0 ? "aviso" : undefined}
        label="Fila travada"
        valor={n(consolidado.travados)}
      />
      {compacto ? null : (
        <>
          <Kpi
            ico="ok"
            tom={consolidado.concluidos > 0 ? "ok" : undefined}
            label="Arquivos lidos"
            valor={n(consolidado.concluidos)}
            variacao={consolidado.vsOntem.concluidos}
            variacaoTom={consolidado.vsOntem.concluidos >= 0 ? "ok" : "aviso"}
          />
          <Kpi
            ico="erro"
            tom={consolidado.arquivosComErro > 0 ? "erro" : undefined}
            label="Arquivos com erro"
            valor={n(consolidado.arquivosComErro)}
            variacao={consolidado.vsOntem.erros}
            variacaoTom={consolidado.vsOntem.erros > 0 ? "erro" : "ok"}
          />
        </>
      )}
    </section>
  );
}

export function CardSub({
  card,
  periodo,
  atualizacao,
}: {
  card: CardSubadquirente;
  periodo: Periodo;
  atualizacao: string;
}) {
  return (
    <article className="ficha" data-status={card.status}>
      <header>
        <div>
          <h2>{card.nome}</h2>
          <p>#{card.id}</p>
        </div>
        <span className="badge" data-status={card.status}>
          {ROTULO[card.status]}
        </span>
      </header>
      <dl>
        <div>
          <dt>Ok</dt>
          <dd>{n(card.concluidos)}</dd>
        </div>
            <div data-tom={card.falhas > 0 ? "erro" : undefined}>
          <dt>Erro</dt>
          <dd>{n(card.falhas)}</dd>
        </div>
        <div>
          <dt>Taxa</dt>
          <dd>{card.taxaSucesso}%</dd>
        </div>
        <div data-tom={card.travados > 0 ? "aviso" : undefined}>
          <dt>Fila</dt>
          <dd>{n(card.processando)}</dd>
        </div>
        <div data-tom={card.atrasados > 0 ? "aviso" : undefined}>
          <dt>Atraso</dt>
          <dd>{n(card.atrasados)}</dd>
        </div>
        <div data-tom={card.ediNaoChegou > 0 ? "aviso" : undefined}>
          <dt>Não chegou</dt>
          <dd>{n(card.ediNaoChegou)}</dd>
        </div>
      </dl>
      {card.motivoFalha ? <p className="ficha-nota">{card.motivoFalha}</p> : null}
      <p className="ficha-rodape">
        Última leitura {atualizacao}
        {" · "}
        <Link href={comPeriodo("/", periodo, { customer: card.id }, "detalhes")}>Arquivos</Link>
      </p>
    </article>
  );
}

export function TabelaArquivos({ arquivos, periodo }: { arquivos: ArquivoApi[]; periodo: Periodo }) {
  return (
    <div className="tabela-wrap">
      <table className="tabela">
        <thead>
          <tr>
            <th>Id</th>
            <th>Subadquirente</th>
            <th>Referência</th>
            <th>Arquivo</th>
            <th>Situação</th>
            <th>Processado</th>
            <th>Retorno</th>
            <th>Criado em</th>
            <th>Ação</th>
          </tr>
        </thead>
        <tbody>
          {arquivos.length === 0 ? (
            <tr>
              <td colSpan={9}>Nenhum arquivo EDI neste recorte.</td>
            </tr>
          ) : (
            arquivos.map((a) => (
              <tr
                key={a.id || `${a.referencia}-${a.arquivo}`}
                data-tom={a.processado === 4 ? "erro" : a.processado === 1 ? "ok" : "aviso"}
              >
                <td>{a.id || "—"}</td>
                <td>
                  {a.customersId || "—"}
                  {a.empresa ? (
                    <>
                      <br />
                      <span className="muted">{a.empresa}</span>
                    </>
                  ) : null}
                </td>
                <td>
                  <code>{a.referencia || "—"}</code>
                </td>
                <td>
                  <code>{a.arquivo || "—"}</code>
                </td>
                <td title={a.situacao || undefined}>{rotuloSituacao(a.situacao) || "—"}</td>
                <td>{a.processado ?? "—"}</td>
                <td>
                  <code>{a.arquivoRetorno || "—"}</code>
                </td>
                <td>{a.createdAt || "—"}</td>
                <td>
                  {arquivoComErro(a.processado, a.situacao) ? <ReprocessarUm id={a.id} periodo={periodo} /> : "—"}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function TabelaExcecao({
  cards,
  periodo,
}: {
  cards: CardSubadquirente[];
  periodo: Periodo;
}) {
  const linhas = cards.filter((c) => c.status !== "operacional");

  return (
    <section className="painel" aria-label="Exceções do recorte">
      <div className="painel-barra">
        <h2 className="painel-titulo">Exceções</h2>
        <span className="painel-count">{linhas.length} para resolver</span>
      </div>
      <div className="tabela-wrap painel-tabela">
        <table className="tabela">
          <thead>
            <tr>
              <th>Subadquirente</th>
              <th>Motivo</th>
              <th className="num">Ok</th>
              <th className="num">Erro</th>
              <th className="num">Atraso</th>
              <th className="num">Fila</th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 ? (
              <tr>
                <td colSpan={6}>Nenhuma exceção neste recorte.</td>
              </tr>
            ) : (
              linhas.map((c) => (
                <tr key={c.id} data-tom={c.status === "falha" ? "erro" : "aviso"}>
                  <td>
                    <Link href={comPeriodo("/", periodo, { customer: c.id }, "detalhes")}>{c.nome}</Link>
                    <br />
                    <span className="muted">#{c.id}</span>
                  </td>
                  <td>{c.motivoFalha || ROTULO[c.status]}</td>
                  <td className="num">{n(c.concluidos)}</td>
                  <td className="num" data-tom={c.falhas > 0 ? "erro" : undefined}>
                    {n(c.falhas)}
                  </td>
                  <td className="num" data-tom={c.atrasados > 0 ? "aviso" : undefined}>
                    {n(c.atrasados)}
                  </td>
                  <td className="num" data-tom={c.travados > 0 ? "aviso" : undefined}>
                    {n(c.travados)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const ROTULO_EDI: Record<EstadoEdi, string> = {
  concluido: "Concluído",
  na_fila: "Na fila",
  pendente: "Pendente",
  erro: "Com erro",
  nao_chegou: "Não chegou",
};

/** Erro primeiro, depois o que passou do horário, e só então a fila normal. */
const PESO_EDI: Record<EstadoEdi, number> = {
  erro: 0,
  nao_chegou: 1,
  na_fila: 2,
  pendente: 3,
  concluido: 4,
};

type LinhaPendencia = {
  dia: string;
  customerId: number;
  empresa: string | null;
  ediRef: string;
  estado: EstadoEdi;
  arquivos: number;
  vazios: number;
  ultimoRecebido: string | null;
  horario: string;
  atrasado: boolean;
};

function linhasDasPendencias(pendencias: PendenciaCliente[]): LinhaPendencia[] {
  const linhas = pendencias.flatMap((p) => [
    ...p.faltando.map((f) => ({
      dia: f.dia,
      customerId: p.customerId,
      empresa: p.empresa,
      ediRef: f.ediRef,
      estado: "nao_chegou" as EstadoEdi,
      arquivos: 0,
      vazios: f.vazios,
      ultimoRecebido: f.ultimoRecebido,
      horario: f.horario ?? "00:00",
      atrasado: Boolean(f.atrasado),
    })),
    ...p.emAberto.map((a) => ({
      dia: a.dia,
      customerId: p.customerId,
      empresa: p.empresa,
      ediRef: a.ediRef,
      estado: a.estado as EstadoEdi,
      arquivos: a.arquivos,
      vazios: 0,
      ultimoRecebido: a.ultimoRecebido,
      horario: a.horario ?? "00:00",
      atrasado: false,
    })),
  ]);

  return linhas.sort(
    (a, b) =>
      PESO_EDI[a.estado] - PESO_EDI[b.estado] ||
      Number(b.atrasado) - Number(a.atrasado) ||
      a.dia.localeCompare(b.dia) ||
      (a.empresa ?? "").localeCompare(b.empresa ?? "", "pt-BR") ||
      a.ediRef.localeCompare(b.ediRef),
  );
}

function detalheLinha(l: LinhaPendencia): string {
  if (l.estado === "nao_chegou") {
    if (l.vazios > 0) return `chegou vazio · ${n(l.vazios)} arquivo${l.vazios === 1 ? "" : "s"}`;
    return l.atrasado ? `não chegou · esperado ${l.horario}` : `no horário · esperado ${l.horario}`;
  }
  return `${n(l.arquivos)} arquivo${l.arquivos === 1 ? "" : "s"} · esperado ${l.horario}`;
}

function tomLinha(estado: EstadoEdi, atrasado: boolean): "erro" | "aviso" | undefined {
  if (estado === "erro") return "erro";
  if (estado === "nao_chegou") return atrasado ? "aviso" : undefined;
  return "aviso";
}

export function TabelaPendencias({
  pendencias,
  periodo,
}: {
  pendencias: PendenciaCliente[];
  periodo: Periodo;
}) {
  const linhas = linhasDasPendencias(pendencias);
  const naoChegou = linhas.filter((l) => l.estado === "nao_chegou").length;
  const emAberto = linhas.length - naoChegou;
  const porDia = !ehDiaUnico(periodo);

  return (
    <section className="painel" id="detalhes" aria-label="Pendências">
      <div className="painel-barra">
        <h2 className="painel-titulo">Pendências</h2>
        <span className="painel-count">
          {linhas.length === 0
            ? "Nada em aberto"
            : `${naoChegou} não chegou · ${emAberto} em aberto`}
        </span>
      </div>
      <p className="painel-nota">
        Todo EDI esperado que não concluiu. Chegar não é concluir: na fila e pendente são arquivos que já chegaram e
        ainda estão sendo processados.
      </p>
      <div className="tabela-wrap painel-tabela">
        <table className="tabela">
          <thead>
            <tr>
              {porDia ? <th className="tabela-col-dia">Dia</th> : null}
              <th>Subadquirente</th>
              <th className="tabela-col-edi">EDI esperado</th>
              <th>Status</th>
              <th>Detalhe</th>
              <th className="tabela-col-quando">Último recebido</th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 ? (
              <tr>
                <td colSpan={porDia ? 6 : 5}>Todo EDI esperado concluiu neste recorte.</td>
              </tr>
            ) : (
              linhas.map((l) => (
                <tr key={`${l.dia}-${l.customerId}-${l.ediRef}`} data-tom={tomLinha(l.estado, l.atrasado)}>
                  {porDia ? <td className="tabela-col-dia">{diaBr(l.dia)}</td> : null}
                  <td>
                    <Link href={comPeriodo("/", { de: l.dia, ate: l.dia }, { customer: l.customerId }, "detalhes")}>
                      {l.empresa || `Cliente ${l.customerId}`}
                    </Link>
                    <br />
                    <span className="muted">{`#${l.customerId}`}</span>
                  </td>
                  <td className="tabela-col-edi">
                    <code className="tabela-ref">{l.ediRef}</code>
                  </td>
                  <td>
                    <span
                      className="badge"
                      data-status={
                        l.estado === "erro"
                          ? "falha"
                          : l.estado === "nao_chegou" && !l.atrasado
                            ? "operacional"
                            : "atencao"
                      }
                    >
                      {ROTULO_EDI[l.estado]}
                    </span>
                  </td>
                  <td>{detalheLinha(l)}</td>
                  <td className="tabela-col-quando muted">{quandoBr(l.ultimoRecebido)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const ROTULO_ATRASO: Record<TipoAtraso, string> = {
  faltando: "Não chegou",
  travado: "Parse travado",
  fila: "Fora da fila",
};

export function TabelaAtrasos({ atrasos, periodo }: { atrasos: AtrasoEdi[]; periodo: Periodo }) {
  const porDia = !ehDiaUnico(periodo);
  const escopo = porDia ? "neste período" : "neste horário";

  return (
    <section className="painel" id="atrasos" aria-label="Atrasos do recorte">
      <div className="painel-barra">
        <h2 className="painel-titulo">Atrasos</h2>
        <span className="painel-count">
          {atrasos.length === 0 ? `Nada atrasado ${escopo}` : `${atrasos.length} para resolver`}
        </span>
      </div>
      <p className="painel-nota">
        Só entra o que já deveria ter andado: EDI cujo horário do cliente passou, ou arquivo parado na fila/parse há
        mais de 45 min.
      </p>
      <div className="tabela-wrap painel-tabela">
        <table className="tabela">
          <thead>
            <tr>
              {porDia ? <th className="tabela-col-dia">Dia</th> : null}
              <th>Subadquirente</th>
              <th>Tipo</th>
              <th className="tabela-col-edi">EDI / arquivo</th>
              <th>Detalhe</th>
            </tr>
          </thead>
          <tbody>
            {atrasos.length === 0 ? (
              <tr>
                <td colSpan={porDia ? 5 : 4}>Nenhum atraso {escopo}.</td>
              </tr>
            ) : (
              atrasos.map((a) => (
                <tr
                  key={`${a.tipo}-${a.dia}-${a.customerId}-${a.ediRef}-${a.arquivoId ?? "ref"}`}
                  data-tom={a.tipo === "travado" ? "erro" : "aviso"}
                >
                  {porDia ? <td className="tabela-col-dia">{diaBr(a.dia)}</td> : null}
                  <td>
                    <Link href={comPeriodo("/", { de: a.dia, ate: a.dia }, { customer: a.customerId }, "atrasos")}>
                      {a.empresa || `Cliente ${a.customerId}`}
                    </Link>
                    <br />
                    <span className="muted">{`#${a.customerId}`}</span>
                  </td>
                  <td>
                    <span className="badge" data-status={a.tipo === "travado" ? "falha" : "atencao"}>
                      {ROTULO_ATRASO[a.tipo]}
                    </span>
                  </td>
                  <td className="tabela-col-edi">
                    <code className="tabela-ref">{a.ediRef}</code>
                    {a.arquivo ? (
                      <>
                        <br />
                        <span className="muted">{a.arquivo}</span>
                      </>
                    ) : null}
                  </td>
                  <td>{a.detalhe}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
