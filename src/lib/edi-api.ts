import { connection } from "next/server";
import { cache } from "react";
import { ACQUIRERS, resolveAcquirerByCodigo, type Acquirer } from "@/lib/acquirers";
import type { ChegadaAdquirente, Estado } from "@/lib/edi";

export class EdiApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "EdiApiError";
  }
}

export type ArquivoEdiApi = {
  codigoAdquirente: string;
  nomeAdquirente: string;
  arquivo: string;
  dataMovimento: string | null;
  tipoProcessamento: string | null;
  estabelecimento: string | null;
};

type LinhaMovimento = {
  codigo_adquirente?: string | number;
  codigoAdquirente?: string | number;
  nome_adquirente?: string;
  nomeAdquirente?: string;
  arquivo?: string;
  data_movimento?: string;
  dataMovimento?: string;
  tipo_processamento?: string;
  tipoProcessamento?: string;
  estabelecimento?: string;
};

type PaginaAdonis = {
  data?: LinhaMovimento[];
  lastPage?: number;
  last_page?: number;
};

function baseUrl(): string {
  return (process.env.EDI_API_BASE_URL ?? "https://api.movingpay.com.br").replace(/\/$/, "");
}

function token(): string | undefined {
  return process.env.EDI_API_TOKEN;
}

function customerId(): string | undefined {
  return process.env.EDI_API_CUSTOMER;
}

function classificarTipo(tipo: string | null): Estado {
  const t = (tipo ?? "").toLowerCase();
  if (!t) return "aguardando";
  if (t.includes("erro") || t.includes("fail") || t.includes("empty") || t.includes("not_found")) return "erro";
  if (t.includes("fila") || t.includes("pend") || t.includes("process")) return "processando";
  return "concluido";
}

function acquirerDe(codigo: string, nome: string): Acquirer {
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

async function pagina(dia: string, page: number): Promise<{ linhas: LinhaMovimento[]; lastPage: number }> {
  const jwt = token();
  const customer = customerId();
  if (!jwt) {
    throw new EdiApiError("EDI_API_TOKEN ausente. Cole o Bearer do console de producao no .env.local.");
  }
  if (!customer) {
    throw new EdiApiError("EDI_API_CUSTOMER ausente. Informe o customers_id no header Customer.");
  }

  const inicio = `${dia} 00:00:00`;
  const fim = `${dia} 23:59:59`;
  const query = new URLSearchParams({
    start_date: inicio,
    finish_date: fim,
    page: String(page),
    limit: "100",
  });

  const url = `${baseUrl()}/api/v3/adquirentes/edi?${query.toString()}`;
  const resposta = await fetch(url, {
    headers: {
      Authorization: jwt.startsWith("Bearer ") ? jwt : `Bearer ${jwt}`,
      Customer: customer,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const texto = await resposta.text();
  if (!resposta.ok) {
    throw new EdiApiError(
      `API ${resposta.status}: ${texto.slice(0, 280) || resposta.statusText}`,
      resposta.status,
    );
  }

  let json: PaginaAdonis | LinhaMovimento[] = [];
  try {
    json = JSON.parse(texto) as PaginaAdonis | LinhaMovimento[];
  } catch {
    throw new EdiApiError("A API nao devolveu JSON valido.");
  }

  if (Array.isArray(json)) {
    return { linhas: json, lastPage: 1 };
  }

  return {
    linhas: json.data ?? [],
    lastPage: Number(json.lastPage ?? json.last_page ?? 1),
  };
}

export const arquivosDoDiaViaApi = cache(async (dia: string): Promise<ArquivoEdiApi[]> => {
  await connection();

  const todos: LinhaMovimento[] = [];
  let page = 1;
  let lastPage = 1;

  do {
    const lote = await pagina(dia, page);
    todos.push(...lote.linhas);
    lastPage = lote.lastPage;
    page += 1;
  } while (page <= lastPage && page <= 20);

  return todos.map((linha) => ({
    codigoAdquirente: String(linha.codigo_adquirente ?? linha.codigoAdquirente ?? ""),
    nomeAdquirente: String(linha.nome_adquirente ?? linha.nomeAdquirente ?? ""),
    arquivo: String(linha.arquivo ?? ""),
    dataMovimento: linha.data_movimento ?? linha.dataMovimento ?? null,
    tipoProcessamento: linha.tipo_processamento ?? linha.tipoProcessamento ?? null,
    estabelecimento: linha.estabelecimento ?? null,
  }));
});

export async function chegadasDoDiaViaApi(dia: string): Promise<ChegadaAdquirente[]> {
  const arquivos = await arquivosDoDiaViaApi(dia);
  const mapa = new Map<string, ChegadaAdquirente>(ACQUIRERS.map((a) => [a.codigo, vazio(a)]));

  for (const arquivo of arquivos) {
    if (!arquivo.codigoAdquirente && !arquivo.nomeAdquirente) continue;
    const codigo = arquivo.codigoAdquirente || arquivo.nomeAdquirente;
    const atual = mapa.get(codigo) ?? vazio(acquirerDe(codigo, arquivo.nomeAdquirente));
    const estado = classificarTipo(arquivo.tipoProcessamento);

    atual.total += 1;
    atual.porEstado[estado] += 1;
    if (arquivo.tipoProcessamento && !atual.situacoes.includes(arquivo.tipoProcessamento)) {
      atual.situacoes.push(arquivo.tipoProcessamento);
    }
    if (arquivo.dataMovimento && (!atual.ultimaChegada || arquivo.dataMovimento > atual.ultimaChegada)) {
      atual.ultimaChegada = arquivo.dataMovimento;
    }
    mapa.set(codigo, atual);
  }

  return [...mapa.values()];
}
