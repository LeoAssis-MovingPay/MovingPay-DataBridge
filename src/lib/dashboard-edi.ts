import { connection } from "next/server";
import { cache } from "react";
import { listarArquivosAbertos, listarHorariosEdi, montarAtrasosEdi } from "@/lib/atrasos-edi";
import { DbUnavailableError, queryAuth } from "@/lib/db";
import { statsArquivosLocal, statsSerieLocal } from "@/lib/local/leitura";
import { memoTtl } from "@/lib/memo";
import { diasDoPeriodo, ehDiaUnico, janelaCivil, somarDias, type Periodo } from "@/lib/periodo";
import { rotuloSituacao, SQL_SEM_VAZIO } from "@/lib/situacao-edi";
import { verificarEdiDoPeriodo } from "@/lib/verificar-edi";

export type StatusCard = "operacional" | "atencao" | "falha";

export type CardSubadquirente = {
  id: number;
  nome: string;
  iniciais: string;
  status: StatusCard;
  concluidos: number;
  falhas: number;
  processando: number;
  atrasados: number;
  travados: number;
  totalArquivos: number;
  taxaSucesso: number;
  /** Esperados do dia pelo vinculo SFTP, abertos por estado do que chegou. */
  ediEsperados: number;
  ediConcluidos: number;
  ediNaFila: number;
  ediPendentes: number;
  ediComErro: number;
  ediNaoChegou: number;
  motivoFalha: string | null;
  ultimaLeitura: string | null;
  refs: string[];
};

export type ConsolidadoEdi = {
  subadquirentes: number;
  operacionais: number;
  atencao: number;
  falhas: number;
  concluidos: number;
  arquivosComErro: number;
  pendentes: number;
  travados: number;
  taxaSucesso: number;
  vsOntem: { concluidos: number; erros: number };
  ediEsperados: number;
  ediConcluidos: number;
  ediNaFila: number;
  ediPendentes: number;
  ediComErro: number;
  ediNaoChegou: number;
};

export type PontoSerieEdi = {
  dia: string;
  concluidos: number;
  erros: number;
};

type CampoNumericoDoCard = {
  [K in keyof CardSubadquirente]: CardSubadquirente[K] extends number ? K : never;
}[keyof CardSubadquirente];

type StatArquivo = {
  id: number;
  nome: string | null;
  total: number;
  concluidos: number;
  falhas: number;
  ultimaLeitura: string | null;
  motivoFalha: string | null;
};

function codigoMysql(erro: unknown): string {
  const cause = erro instanceof DbUnavailableError ? erro.cause : erro;
  if (cause && typeof cause === "object" && "code" in cause) {
    return String((cause as { code?: string }).code ?? "");
  }
  return "";
}

export function iniciais(nome: string): string {
  const partes = nome
    .split(/\s+/)
    .filter((p) => p.length > 1 && !/^(DE|DA|DO|DAS|DOS|SA|S\/A|LTDA|E)$/i.test(p));
  const a = partes[0]?.[0] ?? nome[0] ?? "?";
  const b = partes[1]?.[0] ?? partes[0]?.[1] ?? "";
  return `${a}${b}`.toUpperCase();
}

export function relativa(quando: string | null, agora: Date): string {
  if (!quando) return "sem leitura no dia";
  const bruto = quando.includes("T") ? quando : quando.replace(" ", "T");
  const data = new Date(/Z$|[+-]\d{2}:\d{2}$/.test(bruto) ? bruto : `${bruto}Z`);
  if (Number.isNaN(data.getTime())) return quando;
  const delta = Math.max(0, agora.getTime() - data.getTime());
  const min = Math.floor(delta / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `ha ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `ha ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `ha ${dias} d`;
}

function statusDe(card: Omit<CardSubadquirente, "status">): StatusCard {
  if (card.falhas > 0) return "falha";
  if (card.atrasados > 0 || card.travados > 0) return "atencao";
  return "operacional";
}

function ordem(a: CardSubadquirente, b: CardSubadquirente): number {
  const peso = { falha: 0, atencao: 1, operacional: 2 };
  return peso[a.status] - peso[b.status] || a.nome.localeCompare(b.nome);
}

async function statsArquivos(periodo: Periodo, customerId?: number): Promise<Map<number, StatArquivo>> {
  const { inicio, fim } = janelaCivil(periodo);
  const filtro = customerId ? "AND a.customers_id = ?" : "";
  const params = customerId ? [inicio, fim, customerId] : [inicio, fim];

  try {
    const rows = (await statsArquivosLocal(inicio, fim, customerId)) ?? await queryAuth<{
      id: number;
      nome: string | null;
      total: number;
      concluidos: number;
      falhas: number;
      ultima_leitura: string | null;
      motivo: string | null;
    }>(
      `SELECT
         a.customers_id AS id,
         e.razao_social AS nome,
         COUNT(*) AS total,
         SUM(CASE
           WHEN a.processado = 1 THEN 1
           WHEN LOWER(IFNULL(a.situacao, '')) IN ('concluido', 'concluído', 'sucesso') THEN 1
           ELSE 0
         END) AS concluidos,
         SUM(CASE
           WHEN a.processado = 4 THEN 1
           WHEN LOWER(IFNULL(a.situacao, '')) = 'file_not_found' THEN 1
           WHEN LOWER(IFNULL(a.situacao, '')) LIKE '%erro%' THEN 1
           WHEN LOWER(IFNULL(a.situacao, '')) LIKE '%fail%' THEN 1
           ELSE 0
         END) AS falhas,
         MAX(a.created_at) AS ultima_leitura,
         SUBSTRING_INDEX(
           GROUP_CONCAT(
             CASE
               WHEN a.processado = 4
                 OR LOWER(IFNULL(a.situacao, '')) = 'file_not_found'
                 OR LOWER(IFNULL(a.situacao, '')) LIKE '%erro%'
                 THEN NULLIF(a.situacao, '')
               ELSE NULL
             END
             ORDER BY a.id DESC
             SEPARATOR '||'
           ),
           '||',
           1
         ) AS motivo
       FROM arquivos a
       LEFT JOIN empresas e ON e.id = a.customers_id
       WHERE a.deleted_at IS NULL
         AND LEFT(a.referencia, 4) = 'EDI_'
         AND ${SQL_SEM_VAZIO}
         AND a.created_at >= ?
         AND a.created_at <= ?
         ${filtro}
       GROUP BY a.customers_id, e.razao_social`,
      params,
    );

    return new Map(
      rows.map((r) => [
        Number(r.id),
        {
          id: Number(r.id),
          nome: r.nome,
          total: Number(r.total) || 0,
          concluidos: Number(r.concluidos) || 0,
          falhas: Number(r.falhas) || 0,
          ultimaLeitura: r.ultima_leitura,
          motivoFalha: r.motivo,
        },
      ]),
    );
  } catch (erro) {
    if (codigoMysql(erro) !== "ER_BAD_FIELD_ERROR") throw erro;
    const rows = await queryAuth<{ id: number; nome: string | null; total: number; ultima_leitura: string | null }>(
      `SELECT a.customers_id AS id, e.razao_social AS nome, COUNT(*) AS total, MAX(a.created_at) AS ultima_leitura
       FROM arquivos a
       LEFT JOIN empresas e ON e.id = a.customers_id
       WHERE a.deleted_at IS NULL
         AND LEFT(a.referencia, 4) = 'EDI_'
         AND a.created_at >= ?
         AND a.created_at <= ?
         ${filtro}
       GROUP BY a.customers_id, e.razao_social`,
      params,
    );
    return new Map(
      rows.map((r) => [
        Number(r.id),
        {
          id: Number(r.id),
          nome: r.nome,
          total: Number(r.total) || 0,
          concluidos: Number(r.total) || 0,
          falhas: 0,
          ultimaLeitura: r.ultima_leitura,
          motivoFalha: null,
        },
      ]),
    );
  }
}

type PontoStat = {
  dia: string;
  id: number;
  concluidos: number;
  erros: number;
};

async function statsSerie(periodo: Periodo, customerId?: number): Promise<PontoStat[]> {
  // A serie sempre mostra ao menos uma semana: com um dia so, o grafico
  // continua sendo a comparacao com os seis anteriores.
  const comeco = somarDias(periodo.ate, -6);
  const inicio = `${comeco < periodo.de ? comeco : periodo.de} 00:00:00`;
  const fim = `${periodo.ate} 23:59:59`;
  const filtro = customerId ? "AND a.customers_id = ?" : "";
  const params = customerId ? [inicio, fim, customerId] : [inicio, fim];

  try {
    const rows = (await statsSerieLocal(inicio, fim, customerId)) ?? await queryAuth<{
      dia: string;
      id: number;
      concluidos: number;
      erros: number;
    }>(
      `SELECT
         DATE_FORMAT(a.created_at, '%Y-%m-%d') AS dia,
         a.customers_id AS id,
         SUM(CASE
           WHEN a.processado = 1 THEN 1
           WHEN LOWER(IFNULL(a.situacao, '')) IN ('concluido', 'concluído', 'sucesso') THEN 1
           ELSE 0
         END) AS concluidos,
         SUM(CASE
           WHEN a.processado = 4 THEN 1
           WHEN LOWER(IFNULL(a.situacao, '')) = 'file_not_found' THEN 1
           WHEN LOWER(IFNULL(a.situacao, '')) LIKE '%erro%' THEN 1
           WHEN LOWER(IFNULL(a.situacao, '')) LIKE '%fail%' THEN 1
           ELSE 0
         END) AS erros
       FROM arquivos a
       WHERE a.deleted_at IS NULL
         AND LEFT(a.referencia, 4) = 'EDI_'
         AND ${SQL_SEM_VAZIO}
         AND a.created_at >= ?
         AND a.created_at <= ?
         ${filtro}
       GROUP BY DATE_FORMAT(a.created_at, '%Y-%m-%d'), a.customers_id`,
      params,
    );
    return rows.map((r) => ({
      dia: String(r.dia).slice(0, 10),
      id: Number(r.id),
      concluidos: Number(r.concluidos) || 0,
      erros: Number(r.erros) || 0,
    }));
  } catch (erro) {
    if (codigoMysql(erro) !== "ER_BAD_FIELD_ERROR") throw erro;
    const rows = await queryAuth<{ dia: string; id: number; total: number }>(
      `SELECT DATE_FORMAT(a.created_at, '%Y-%m-%d') AS dia, a.customers_id AS id, COUNT(*) AS total
       FROM arquivos a
       WHERE a.deleted_at IS NULL
         AND LEFT(a.referencia, 4) = 'EDI_'
         AND a.created_at >= ?
         AND a.created_at <= ?
         ${filtro}
       GROUP BY DATE_FORMAT(a.created_at, '%Y-%m-%d'), a.customers_id`,
      params,
    );
    return rows.map((r) => ({
      dia: String(r.dia).slice(0, 10),
      id: Number(r.id),
      concluidos: Number(r.total) || 0,
      erros: 0,
    }));
  }
}

function serieDosCards(periodo: Periodo, pontos: PontoStat[], ids: number[]): PontoSerieEdi[] {
  const set = new Set(ids);
  const porDia = new Map<string, { concluidos: number; erros: number }>();
  for (const p of pontos) {
    if (!set.has(p.id)) continue;
    const acc = porDia.get(p.dia) ?? { concluidos: 0, erros: 0 };
    acc.concluidos += p.concluidos;
    acc.erros += p.erros;
    porDia.set(p.dia, acc);
  }

  const dias = ehDiaUnico(periodo)
    ? Array.from({ length: 7 }, (_, i) => somarDias(periodo.ate, i - 6))
    : diasDoPeriodo(periodo);

  return dias.map((d) => ({ dia: d, ...(porDia.get(d) ?? { concluidos: 0, erros: 0 }) }));
}

async function montarDashboardEdiInterno(periodo: Periodo, customerId?: number) {
  await connection();
  const [verificacao, stats, pontosSerie, horarios, abertos] = await Promise.all([
    verificarEdiDoPeriodo(periodo, customerId),
    statsArquivos(periodo, customerId),
    statsSerie(periodo, customerId),
    listarHorariosEdi(customerId),
    listarArquivosAbertos(periodo, customerId),
  ]);

  const atrasos = montarAtrasosEdi(verificacao.pendencias, horarios, abertos);
  const nomesEmpresa = new Map(verificacao.clientes.map((c) => [c.customerId, c.empresa]));
  for (const item of atrasos.itens) {
    if (!item.empresa) item.empresa = nomesEmpresa.get(item.customerId) ?? null;
  }

  const cards: CardSubadquirente[] = verificacao.clientes.map((cliente) => {
    const stat = stats.get(cliente.customerId);
    const totalArquivos = stat?.total ?? 0;
    const concluidos = stat?.concluidos ?? 0;
    const falhas = stat?.falhas ?? 0;
    const processando = Math.max(0, totalArquivos - concluidos - falhas);
    // O que esta na fila conta no denominador: senao um dia inteiro travado marca 100%.
    const denominador = concluidos + falhas + processando;
    const atrasoCliente = atrasos.porCliente.get(cliente.customerId);
    const atrasados = atrasoCliente?.atrasados ?? 0;
    const travados = atrasoCliente?.travados ?? 0;
    const base = {
      id: cliente.customerId,
      nome: cliente.empresa || `Cliente ${cliente.customerId}`,
      iniciais: iniciais(cliente.empresa || String(cliente.customerId)),
      concluidos,
      falhas,
      processando,
      atrasados,
      travados,
      totalArquivos,
      taxaSucesso: denominador === 0 ? 0 : Math.round((concluidos / denominador) * 100),
      ediEsperados: cliente.esperados,
      ediConcluidos: cliente.concluidos,
      ediNaFila: cliente.naFila,
      ediPendentes: cliente.pendentes,
      ediComErro: cliente.comErro,
      ediNaoChegou: cliente.faltando,
      motivoFalha:
        falhas > 0
          ? rotuloSituacao(stat?.motivoFalha) || "Falha no processamento"
          : travados > 0
            ? "Parse travado"
            : atrasados > 0
              ? "EDI em atraso"
              : cliente.naFila + cliente.pendentes > 0
                ? "EDI na fila"
                : null,
      ultimaLeitura: stat?.ultimaLeitura ?? null,
      refs: cliente.refs,
    };
    return { ...base, status: statusDe(base) };
  });

  cards.sort(ordem);

  const soma = (campo: CampoNumericoDoCard) => cards.reduce((s, c) => s + c[campo], 0);

  const concluidos = soma("concluidos");
  const arquivosComErro = soma("falhas");
  const pendentes = atrasos.faltando;
  const travados = atrasos.travados;
  const den = concluidos + arquivosComErro + soma("processando");
  const ids = cards.map((c) => c.id);
  const serie = serieDosCards(periodo, pontosSerie, ids);
  // Comparar com ontem so diz algo quando o recorte e de um dia.
  const ontem = ehDiaUnico(periodo) ? (serie[serie.length - 2] ?? { concluidos: 0, erros: 0 }) : null;

  const consolidado: ConsolidadoEdi = {
    subadquirentes: cards.length,
    operacionais: cards.filter((c) => c.status === "operacional").length,
    atencao: cards.filter((c) => c.status === "atencao").length,
    falhas: cards.filter((c) => c.status === "falha").length,
    concluidos,
    arquivosComErro,
    pendentes,
    travados,
    taxaSucesso: den === 0 ? 0 : Math.round((concluidos / den) * 100),
    vsOntem: {
      concluidos: ontem ? concluidos - ontem.concluidos : 0,
      erros: ontem ? arquivosComErro - ontem.erros : 0,
    },
    ediEsperados: soma("ediEsperados"),
    ediConcluidos: soma("ediConcluidos"),
    ediNaFila: soma("ediNaFila"),
    ediPendentes: soma("ediPendentes"),
    ediComErro: soma("ediComErro"),
    ediNaoChegou: soma("ediNaoChegou"),
  };

  return { verificacao, cards, consolidado, serie, atrasos: atrasos.itens };
}

// 5 min: o EDI muda devagar e cada montagem são ~14 consultas no réplica. Vencido, entrega o anterior e recalcula atrás.
const dashMemo = memoTtl(
  300_000,
  (periodo: Periodo, customerId?: number) => `${periodo.de}:${periodo.ate}:${customerId ?? "todos"}`,
  montarDashboardEdiInterno,
  { nome: "Dashboard EDI" },
);

export const montarDashboardEdi = cache((periodo: Periodo, customerId?: number) => dashMemo(periodo, customerId));

export function invalidarCacheDashboard() {
  dashMemo.invalidar();
}

export type CelulaMatriz = { dia: string; concluidos: number; erros: number };
export type MatrizChegada = { dias: string[]; porId: Record<number, CelulaMatriz[]> };

async function matrizChegadaInterna(ate: string, customerId?: number): Promise<MatrizChegada> {
  const dias = Array.from({ length: 14 }, (_, i) => somarDias(ate, i - 13));
  const pontos = await statsSerie({ de: dias[0], ate }, customerId);
  const porId: Record<number, CelulaMatriz[]> = {};
  const idx = new Map(dias.map((d, i) => [d, i]));
  for (const p of pontos) {
    const i = idx.get(p.dia);
    if (i == null) continue;
    porId[p.id] ??= dias.map((dia) => ({ dia, concluidos: 0, erros: 0 }));
    porId[p.id][i] = { dia: p.dia, concluidos: p.concluidos, erros: p.erros };
  }
  return { dias, porId };
}

const matrizMemo = memoTtl(
  600_000,
  (ate: string, customerId?: number) => `${ate}:${customerId ?? "todos"}`,
  matrizChegadaInterna,
  { nome: "Matriz de chegada (14 dias)" },
);

/** Últimos 14 dias até `ate`, por subadquirente: concluídos e erros de cada dia (Arquivos EDI e Subadquirentes). */
export const matrizChegada = cache(async (ate: string, customerId?: number) => {
  await connection();
  return matrizMemo(ate, customerId);
});
