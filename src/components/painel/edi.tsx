import Link from "next/link";
import type { CardSubadquirente, MatrizChegada, PontoSerieEdi, StatusCard } from "@/lib/dashboard-edi";
import { comPeriodo, type Periodo } from "@/lib/periodo";
import { Legenda, Pilula, type TomPainel } from "@/components/painel/ui";

export const TOM_STATUS: Record<StatusCard, TomPainel> = { operacional: "ok", atencao: "aviso", falha: "erro" };
export const NOME_STATUS: Record<StatusCard, string> = { operacional: "Ok", atencao: "Atenção", falha: "Falha" };

export function iniciais(nome: string) {
  const partes = nome.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes.length > 1 ? partes[partes.length - 1][0] : (partes[0]?.[1] ?? ""))).toUpperCase();
}

function diaCurto(dia: string, hoje: string) {
  if (dia === hoje) return "hoje";
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d)).toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" }).replace(".", "");
}

/** Lista curta "precisa de atenção" (pior primeiro). */
export function PrecisaAtencao({ cards, periodo, max = 5 }: { cards: CardSubadquirente[]; periodo: Periodo; max?: number }) {
  const ruins = cards
    .filter((c) => c.status !== "operacional")
    .sort((a, b) => (a.status === b.status ? b.falhas + b.atrasados - (a.falhas + a.atrasados) : a.status === "falha" ? -1 : 1));
  if (!ruins.length) {
    return <p className="pn-vazio">Todos os {cards.length} subadquirentes em dia neste recorte.</p>;
  }
  return (
    <div className="pn-lista">
      {ruins.slice(0, max).map((c) => (
        <Link key={c.id} href={comPeriodo("/subadquirentes", periodo, { customer: c.id })} className="pn-linha">
          <span className="pn-avatar" data-tom={TOM_STATUS[c.status]}>
            {iniciais(c.nome)}
          </span>
          <span className="pn-linha-texto">
            <strong>{c.nome}</strong>
            <span>{c.motivoFalha || `${c.falhas} com erro · ${c.atrasados} atrasado(s)`}</span>
          </span>
          <Pilula tom={TOM_STATUS[c.status]}>{NOME_STATUS[c.status]}</Pilula>
        </Link>
      ))}
      {ruins.length > max ? <span className="pn-mais">e mais {ruins.length - max}</span> : null}
    </div>
  );
}

/** Barras dos últimos dias: concluídos (azul) e com erro (vermelho), escala única. */
export function BarrasDias({ serie, hoje }: { serie: PontoSerieEdi[]; hoje: string }) {
  const max = Math.max(1, ...serie.map((p) => p.concluidos + p.erros));
  return (
    <div className="pn-barras-caixa">
      <Legenda
        itens={[
          { cor: "var(--accent)", rotulo: "Concluídos" },
          { cor: "var(--erro)", rotulo: "Com erro" },
        ]}
      />
      <div className="pn-barras" role="img" aria-label={`Arquivos por dia: ${serie.map((p) => `${p.dia} ${p.concluidos} concluídos e ${p.erros} com erro`).join("; ")}`}>
        {serie.map((p) => (
          <div key={p.dia} className="pn-barra" title={`${p.dia}: ${p.concluidos} concluídos, ${p.erros} com erro`}>
            <div className="pn-barra-pilha">
              {p.erros ? <span data-tom="erro" style={{ height: `${(p.erros / max) * 100}%` }} /> : null}
              <span data-tom="ok" style={{ height: `${(p.concluidos / max) * 100}%` }} />
            </div>
            <span className="pn-barra-dia" data-hoje={p.dia === hoje ? "sim" : "nao"}>
              {diaCurto(p.dia, hoje)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export type EstadoCelula = "ok" | "erro" | "parcial" | "sem";

export function estadoCelula(c: { concluidos: number; erros: number } | undefined): EstadoCelula {
  if (!c || c.concluidos + c.erros === 0) return "sem";
  if (c.erros && !c.concluidos) return "erro";
  if (c.erros) return "parcial";
  return "ok";
}

const ROTULO_CELULA: Record<EstadoCelula, string> = { ok: "concluído", erro: "com erro", parcial: "parte com erro", sem: "sem arquivo" };

/** Uma linha de quadradinhos, um por dia (cards de Subadquirentes). */
export function FitaDias({ celulas }: { celulas: { dia: string; concluidos: number; erros: number }[] }) {
  return (
    <div className="pn-fita" aria-label={`Últimos ${celulas.length} dias`}>
      {celulas.map((c) => {
        const e = estadoCelula(c);
        return <span key={c.dia} data-estado={e} title={`${c.dia}: ${ROTULO_CELULA[e]} (${c.concluidos} ok, ${c.erros} erro)`} />;
      })}
    </div>
  );
}

/** Matriz subadquirente × dia (Arquivos EDI). */
export function Matriz({
  matriz,
  cards,
  periodo,
  hoje,
}: {
  matriz: MatrizChegada;
  cards: { id: number; nome: string }[];
  periodo: Periodo;
  hoje: string;
}) {
  const linhas = cards
    .map((c) => ({ ...c, celulas: matriz.porId[c.id] ?? matriz.dias.map((dia) => ({ dia, concluidos: 0, erros: 0 })) }))
    .sort((a, b) => {
      const ea = a.celulas.filter((x) => x.erros).length;
      const eb = b.celulas.filter((x) => x.erros).length;
      return eb - ea || a.nome.localeCompare(b.nome, "pt-BR");
    });
  return (
    <div className="pn-matriz-caixa">
      <Legenda
        itens={[
          { cor: "var(--mz-ok)", rotulo: "Concluído" },
          { cor: "var(--mz-parcial)", rotulo: "Parte com erro" },
          { cor: "var(--mz-erro)", rotulo: "Erro" },
          { cor: "var(--mz-sem)", rotulo: "Sem arquivo" },
        ]}
      />
      <div className="pn-rolagem">
        <table className="pn-matriz">
          <thead>
            <tr>
              <th scope="col">Subadquirente</th>
              {matriz.dias.map((d) => (
                <th key={d} scope="col" data-hoje={d === hoje ? "sim" : "nao"}>
                  {d.slice(8)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.id}>
                <th scope="row">
                  <Link href={comPeriodo("/subadquirentes", periodo, { customer: l.id })}>{l.nome}</Link>
                </th>
                {l.celulas.map((c) => {
                  const e = estadoCelula(c);
                  return (
                    <td key={c.dia}>
                      <Link
                        href={comPeriodo("/arquivos", { de: c.dia, ate: c.dia }, { customer: l.id })}
                        className="pn-celula"
                        data-estado={e}
                        title={`${l.nome} · ${c.dia}: ${ROTULO_CELULA[e]} (${c.concluidos} ok, ${c.erros} erro)`}
                        aria-label={`${l.nome}, ${c.dia}: ${ROTULO_CELULA[e]}`}
                      >
                        {e === "erro" ? "×" : e === "parcial" ? "!" : ""}
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
