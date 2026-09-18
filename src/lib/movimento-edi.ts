import { connection } from "next/server";
import { cache } from "react";
import { ACQUIRERS, resolveAcquirerByCodigo, type Acquirer } from "@/lib/acquirers";
import { query } from "@/lib/db";
import type { ChegadaAdquirente, Estado } from "@/lib/edi";

export type ArquivoMovimento = {
  codigoAdquirente: string;
  nomeAdquirente: string;
  arquivo: string;
  dataMovimento: string | null;
  tipoProcessamento: string | null;
  estabelecimento: string | null;
  customersId: number;
};

type LinhaAgrupada = {
  codigo_adquirente: string | number;
  nome_adquirente: string | null;
  tipo_processamento: string | null;
  total: number;
  clientes: number;
  ultima_chegada: string | null;
};

function classificarTipo(tipo: string | null): Estado {
  const t = (tipo ?? "").toLowerCase();
  if (!t) return "aguardando";
  if (t.includes("erro") || t.includes("fail") || t.includes("empty") || t.includes("not_found")) {
    return "erro";
  }
  if (t.includes("fila") || t.includes("pend") || t.includes("process")) return "processando";
  return "concluido";
}

function acquirerDe(codigo: string, nome: string | null): Acquirer {
  return (
    resolveAcquirerByCodigo(codigo) ?? {
      codigo,
      nome: nome || `Adquirente ${codigo}`,
      referencia: `EDI_${codigo}`,
      diretorio: "",
    }
  );
}

function vazio(acquirer: Acquirer): ChegadaAdquirente {
  return {
    acquirer,
    total: 0,
    porEstado: { concluido: 0, processando: 0, aguardando: 0, erro: 0 },
    clientes: 0,
    ultimaChegada: null,
    situacoes: [],
  };
}

function proximoDia(dia: string): string {
  const [ano, mes, d] = dia.split("-").map(Number);
  const base = new Date(Date.UTC(ano, mes - 1, d));
  base.setUTCDate(base.getUTCDate() + 1);
  return base.toISOString().slice(0, 10);
}

const SQL_GRUPO = `
  SELECT
    codigo_adquirente,
    nome_adquirente,
    tipo_processamento,
    COUNT(*) AS total,
    COUNT(DISTINCT customers_id) AS clientes,
    MAX(data_movimento) AS ultima_chegada
  FROM movimento_edi
  WHERE deleted_at IS NULL
    AND data_movimento >= ?
    AND data_movimento < ?
  GROUP BY codigo_adquirente, nome_adquirente, tipo_processamento
`;

const SQL_ARQUIVOS = `
  SELECT
    customers_id,
    codigo_adquirente,
    nome_adquirente,
    arquivo,
    data_movimento,
    tipo_processamento,
    estabelecimento
  FROM movimento_edi
  WHERE deleted_at IS NULL
    AND data_movimento >= ?
    AND data_movimento < ?
  ORDER BY data_movimento DESC
  LIMIT 200
`;

export const chegadasDoDiaCustomer = cache(async (dia: string): Promise<ChegadaAdquirente[]> => {
  await connection();

  const linhas = await query<LinhaAgrupada>(SQL_GRUPO, [`${dia} 00:00:00`, `${proximoDia(dia)} 00:00:00`]);
  const mapa = new Map<string, ChegadaAdquirente>(ACQUIRERS.map((a) => [a.codigo, vazio(a)]));

  for (const linha of linhas) {
    const codigo = String(linha.codigo_adquirente ?? "");
    if (!codigo) continue;
    const alvo = mapa.get(codigo) ?? vazio(acquirerDe(codigo, linha.nome_adquirente));
    const total = Number(linha.total);
    alvo.total += total;
    alvo.porEstado[classificarTipo(linha.tipo_processamento)] += total;
    alvo.clientes = Math.max(alvo.clientes, Number(linha.clientes));
    if (linha.ultima_chegada && (!alvo.ultimaChegada || linha.ultima_chegada > alvo.ultimaChegada)) {
      alvo.ultimaChegada = linha.ultima_chegada;
    }
    if (linha.tipo_processamento && !alvo.situacoes.includes(linha.tipo_processamento)) {
      alvo.situacoes.push(linha.tipo_processamento);
    }
    mapa.set(codigo, alvo);
  }

  return [...mapa.values()];
});

export const arquivosDoDiaCustomer = cache(async (dia: string): Promise<ArquivoMovimento[]> => {
  await connection();

  const linhas = await query<{
    customers_id: number;
    codigo_adquirente: string | number;
    nome_adquirente: string | null;
    arquivo: string | null;
    data_movimento: string | null;
    tipo_processamento: string | null;
    estabelecimento: string | null;
  }>(SQL_ARQUIVOS, [`${dia} 00:00:00`, `${proximoDia(dia)} 00:00:00`]);

  return linhas.map((l) => ({
    codigoAdquirente: String(l.codigo_adquirente ?? ""),
    nomeAdquirente: l.nome_adquirente ?? "",
    arquivo: l.arquivo ?? "",
    dataMovimento: l.data_movimento,
    tipoProcessamento: l.tipo_processamento,
    estabelecimento: l.estabelecimento,
    customersId: Number(l.customers_id),
  }));
});
