import Link from "next/link";
import type { ArquivoApi } from "@/lib/arquivos-api";
import { ReprocessarUm } from "@/components/ReprocessarEdi";
import type { CardSubadquirente, ConsolidadoEdi, StatusCard } from "@/lib/dashboard-edi";
import { delta, n, quandoBr } from "@/lib/format";
import { arquivoComErro, rotuloSituacao } from "@/lib/situacao-edi";
import type { PendenciaCliente } from "@/lib/verificar-edi";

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

export function LeituraDia({ consolidado }: { consolidado: ConsolidadoEdi }) {
  const partes: string[] = [];
  if (consolidado.falhas) partes.push(`${n(consolidado.falhas)} sub com falha`);
  if (consolidado.atencao) partes.push(`${n(consolidado.atencao)} em atenção`);
  if (consolidado.pendentes) partes.push(`${n(consolidado.pendentes)} EDI em falta`);
  if (consolidado.arquivosComErro) partes.push(`${n(consolidado.arquivosComErro)} arquivo com erro`);
  if (partes.length === 0) partes.push("Nada crítico neste dia");

  return <p className="leitura">{partes.join(" · ")}</p>;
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
          <Kpi
            ico="aviso"
            tom={consolidado.pendentes > 0 ? "aviso" : undefined}
            label="EDI em falta"
            valor={n(consolidado.pendentes)}
          />
        </>
      )}
    </section>
  );
}

export function CardSub({
  card,
  dia,
  atualizacao,
}: {
  card: CardSubadquirente;
  dia: string;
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
        <div data-tom={card.pendentes > 0 ? "aviso" : undefined}>
          <dt>Faltando</dt>
          <dd>{n(card.pendentes)}</dd>
        </div>
      </dl>
      {card.motivoFalha ? <p className="ficha-nota">{card.motivoFalha}</p> : null}
      <p className="ficha-rodape">
        Última leitura {atualizacao}
        {" · "}
        <Link href={`/?data=${dia}&customer=${card.id}#detalhes`}>Arquivos</Link>
      </p>
    </article>
  );
}

export function TabelaArquivos({ arquivos, dia }: { arquivos: ArquivoApi[]; dia: string }) {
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
              <td colSpan={9}>Nenhum arquivo EDI neste dia.</td>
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
                  {arquivoComErro(a.processado, a.situacao) ? <ReprocessarUm id={a.id} dia={dia} /> : "—"}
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
  dia,
}: {
  cards: CardSubadquirente[];
  dia: string;
}) {
  const linhas = cards.filter((c) => c.status !== "operacional");

  return (
    <section className="painel" aria-label="Exceções do dia">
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
              <th className="num">Faltando</th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 ? (
              <tr>
                <td colSpan={5}>Nenhuma exceção neste dia.</td>
              </tr>
            ) : (
              linhas.map((c) => (
                <tr key={c.id} data-tom={c.status === "falha" ? "erro" : "aviso"}>
                  <td>
                    <Link href={`/?data=${dia}&customer=${c.id}#detalhes`}>{c.nome}</Link>
                    <br />
                    <span className="muted">#{c.id}</span>
                  </td>
                  <td>{c.motivoFalha || ROTULO[c.status]}</td>
                  <td className="num">{n(c.concluidos)}</td>
                  <td className="num" data-tom={c.falhas > 0 ? "erro" : undefined}>
                    {n(c.falhas)}
                  </td>
                  <td className="num" data-tom={c.pendentes > 0 ? "aviso" : undefined}>
                    {n(c.pendentes)}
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

export function TabelaPendencias({
  pendencias,
  dia,
}: {
  pendencias: PendenciaCliente[];
  dia: string;
}) {
  const linhas = pendencias.flatMap((p) =>
    p.faltando.map((f) => ({
      customerId: p.customerId,
      empresa: p.empresa,
      ediRef: f.ediRef,
      ultimoRecebido: f.ultimoRecebido,
    })),
  );

  return (
    <section className="painel" id="detalhes" aria-label="Pendências">
      <div className="painel-barra">
        <h2 className="painel-titulo">Pendências</h2>
        <span className="painel-count">
          {linhas.length === 0 ? "Nada em falta" : `${linhas.length} EDI em falta`}
        </span>
      </div>
      <div className="tabela-wrap painel-tabela">
        <table className="tabela">
          <thead>
            <tr>
              <th>Subadquirente</th>
              <th className="tabela-col-edi">EDI esperado</th>
              <th className="tabela-col-quando">Último recebido</th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 ? (
              <tr>
                <td colSpan={3}>Nenhuma pendência neste dia.</td>
              </tr>
            ) : (
              linhas.map((l) => (
                <tr key={`${l.customerId}-${l.ediRef}`} data-tom="aviso">
                  <td>
                    <Link href={`/?data=${dia}&customer=${l.customerId}#detalhes`}>
                      {l.empresa || `Cliente ${l.customerId}`}
                    </Link>
                    <br />
                    <span className="muted">{`#${l.customerId}`}</span>
                  </td>
                  <td className="tabela-col-edi">
                    <code className="tabela-ref">{l.ediRef}</code>
                  </td>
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
