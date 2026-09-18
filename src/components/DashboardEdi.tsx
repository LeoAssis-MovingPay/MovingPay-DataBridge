import Link from "next/link";
import type { ArquivoApi } from "@/lib/arquivos-api";
import { ReprocessarUm } from "@/components/ReprocessarEdi";
import type { CardSubadquirente, ConsolidadoEdi, StatusCard } from "@/lib/dashboard-edi";
import { arquivoComErro, rotuloSituacao } from "@/lib/situacao-edi";
import type { PendenciaCliente } from "@/lib/verificar-edi";

const ROTULO: Record<StatusCard, string> = {
  operacional: "Ok",
  atencao: "Atenção",
  falha: "Falha",
};

function n(valor: number) {
  return valor.toLocaleString("pt-BR");
}

export function Kpi({
  label,
  valor,
  tom,
  ico,
}: {
  label: string;
  valor: string;
  tom?: "ok" | "aviso" | "erro";
  ico: "docs" | "ok" | "aviso" | "erro" | "pct" | "money";
}) {
  return (
    <article className="kpi" data-tom={tom}>
      <span className="kpi-ico" data-ico={ico} aria-hidden="true" />
      <div>
        <strong>{valor}</strong>
        <span>{label}</span>
      </div>
    </article>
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
      <Kpi ico="docs" label="Subadquirentes" valor={n(consolidado.subadquirentes)} />
      <Kpi ico="erro" tom="erro" label="Falhas" valor={n(consolidado.falhas)} />
      <Kpi ico="aviso" tom="aviso" label="Atenção" valor={n(consolidado.atencao)} />
      <Kpi ico="pct" label="Taxa" valor={`${consolidado.taxaSucesso}%`} />
      {compacto ? null : (
        <>
          <Kpi ico="ok" tom="ok" label="Ok" valor={n(consolidado.concluidos)} />
          <Kpi ico="erro" tom="erro" label="Erro" valor={n(consolidado.arquivosComErro)} />
          <Kpi
            ico="aviso"
            tom={consolidado.pendentes > 0 ? "aviso" : undefined}
            label="Faltando"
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
        <span data-status={card.status}>{ROTULO[card.status]}</span>
      </header>
      <dl>
        <div>
          <dt>Ok</dt>
          <dd>{n(card.concluidos)}</dd>
        </div>
        <div data-tom="erro">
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

export function TabelaPendencias({ pendencias }: { pendencias: PendenciaCliente[] }) {
  const linhas = pendencias.flatMap((p) =>
    p.faltando.map((f) => ({
      customerId: p.customerId,
      empresa: p.empresa,
      ediRef: f.ediRef,
      ultimoRecebido: f.ultimoRecebido,
    })),
  );

  return (
    <div className="tabela-wrap">
      <table className="tabela">
        <thead>
          <tr>
            <th>Subadquirente</th>
            <th>Empresa</th>
            <th>EDI esperado</th>
            <th>Último recebido</th>
          </tr>
        </thead>
        <tbody>
          {linhas.length === 0 ? (
            <tr>
              <td colSpan={4}>Nenhuma pendência neste dia.</td>
            </tr>
          ) : (
            linhas.map((l) => (
              <tr key={`${l.customerId}-${l.ediRef}`} data-tom="erro">
                <td>{l.customerId}</td>
                <td>{l.empresa || "—"}</td>
                <td>
                  <code>{l.ediRef}</code>
                </td>
                <td>{l.ultimoRecebido || "nunca"}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
