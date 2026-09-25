"use client";

import Link from "next/link";
import {
  comPeriodo,
  diaAnteriorSaoPaulo,
  MAX_DIAS,
  somarDias,
  totalDeDias,
  type Periodo,
} from "@/lib/periodo";

type Atalho = { rotulo: string; dias: number };

const ATALHOS: Atalho[] = [
  { rotulo: "1 dia", dias: 1 },
  { rotulo: "7 dias", dias: 7 },
  { rotulo: "30 dias", dias: 30 },
];

function atalhoPeriodo(dias: number): Periodo {
  const ate = diaAnteriorSaoPaulo();
  return { de: somarDias(ate, -(dias - 1)), ate };
}

/** Campos `de` e `ate`. O envio e GET puro para o link continuar compartilhavel. */
export function FiltroPeriodo({
  periodo,
  onMudou,
}: {
  periodo: Periodo;
  onMudou: (form: HTMLFormElement) => void;
}) {
  return (
    <>
      <label className="filtro">
        <span>De</span>
        <input
          type="date"
          name="de"
          defaultValue={periodo.de}
          max={periodo.ate}
          onChange={(e) => onMudou(e.currentTarget.form!)}
        />
      </label>
      <label className="filtro">
        <span>Até</span>
        <input
          type="date"
          name="ate"
          defaultValue={periodo.ate}
          min={periodo.de}
          max={somarDias(periodo.de, MAX_DIAS - 1)}
          onChange={(e) => onMudou(e.currentTarget.form!)}
        />
      </label>
    </>
  );
}

/** Atalhos como link, para nao dependerem de JS e seguirem compartilhaveis. */
export function AtalhosPeriodo({
  periodo,
  destino,
  extra,
}: {
  periodo: Periodo;
  destino: string;
  /** Demais filtros da pagina, para o atalho nao derrubar o recorte. */
  extra?: Record<string, string | number | undefined>;
}) {
  const dias = totalDeDias(periodo);

  return (
    <div className="filtros-atalhos" role="group" aria-label="Atalhos de período">
      {ATALHOS.map((atalho) => (
        <Link
          key={atalho.dias}
          href={comPeriodo(destino, atalhoPeriodo(atalho.dias), extra)}
          data-ativo={dias === atalho.dias ? "sim" : "nao"}
        >
          {atalho.rotulo}
        </Link>
      ))}
    </div>
  );
}
