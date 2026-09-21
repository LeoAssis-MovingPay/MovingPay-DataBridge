import { connection } from "next/server";
import { cache } from "react";
import { ACQUIRERS, resolveAcquirer, type Acquirer } from "@/lib/acquirers";
import { query } from "@/lib/db";

export type Estado = "concluido" | "processando" | "aguardando" | "erro";

export type ChegadaAdquirente = {
  acquirer: Acquirer;
  total: number;
  porEstado: Record<Estado, number>;
  clientes: number;
  ultimaChegada: string | null;
  /** Valores de `situacao` vistos no dia, para exibir o detalhe cru. */
  situacoes: string[];
};

type LinhaAgrupada = {
  referencia: string;
  situacao: string | null;
  processado: number | null;
  total: number;
  clientes: number;
  ultima_chegada: string | null;
};

/**
 * `processado` e mais confiavel que `situacao`: todo job do gateway atualiza o
 * numerico, mas nem todos escrevem o texto.
 */
function classificar(processado: number | null): Estado {
  switch (processado) {
    case 1:
      return "concluido";
    case 2:
    case 3:
      return "processando";
    case 4:
      return "erro";
    default:
      return "aguardando";
  }
}

/** Data de hoje no fuso de operacao da MovingPay, no formato YYYY-MM-DD. */
export function hojeSaoPaulo(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

/** Hora atual em America/Sao_Paulo, no formato HH:mm. */
export function horaSaoPaulo(agora = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(agora);
  const hora = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minuto = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hora.padStart(2, "0")}:${minuto.padStart(2, "0")}`;
}

export function somarDias(dia: string, delta: number): string {
  const [ano, mes, d] = dia.split("-").map(Number);
  const base = new Date(Date.UTC(ano, mes - 1, d));
  base.setUTCDate(base.getUTCDate() + delta);
  return base.toISOString().slice(0, 10);
}

/** D-1 em America/Sao_Paulo — a data de referencia da TaskVerificarEdi. */
export function diaAnteriorSaoPaulo(): string {
  return somarDias(hojeSaoPaulo(), -1);
}

function proximoDia(dia: string): string {
  return somarDias(dia, 1);
}

const SQL = `
  SELECT
    referencia,
    situacao,
    processado,
    COUNT(*)                    AS total,
    COUNT(DISTINCT customers_id) AS clientes,
    MAX(created_at)             AS ultima_chegada
  FROM arquivos
  WHERE deleted_at IS NULL
    AND referencia LIKE 'EDI\\_%'
    AND created_at >= ?
    AND created_at <  ?
  GROUP BY referencia, situacao, processado
`;

export const chegadasDoDia = cache(async (dia: string): Promise<ChegadaAdquirente[]> => {
  await connection();

  const linhas = await query<LinhaAgrupada>(SQL, [`${dia} 00:00:00`, `${proximoDia(dia)} 00:00:00`]);

  const porAcquirer = new Map<string, ChegadaAdquirente>(
    ACQUIRERS.map((acquirer) => [
      acquirer.codigo,
      {
        acquirer,
        total: 0,
        porEstado: { concluido: 0, processando: 0, aguardando: 0, erro: 0 },
        clientes: 0,
        ultimaChegada: null,
        situacoes: [],
      },
    ]),
  );

  for (const linha of linhas) {
    const acquirer = resolveAcquirer(linha.referencia);
    if (!acquirer) continue;

    const alvo = porAcquirer.get(acquirer.codigo);
    if (!alvo) continue;

    const total = Number(linha.total);
    alvo.total += total;
    alvo.porEstado[classificar(linha.processado)] += total;
    alvo.clientes = Math.max(alvo.clientes, Number(linha.clientes));

    if (linha.ultima_chegada && (!alvo.ultimaChegada || linha.ultima_chegada > alvo.ultimaChegada)) {
      alvo.ultimaChegada = linha.ultima_chegada;
    }
    if (linha.situacao && !alvo.situacoes.includes(linha.situacao)) {
      alvo.situacoes.push(linha.situacao);
    }
  }

  return [...porAcquirer.values()];
});
