import { connection } from "next/server";
import { cache } from "react";
import { query, queryAuth } from "@/lib/db";
import { chegadasLocal, ultimosLocal } from "@/lib/local/leitura";
import { diasDoPeriodo, janelaEdi, somarDias, sqlDiaRef, type Periodo } from "@/lib/periodo";
import { classificarArquivo } from "@/lib/situacao-edi";

/**
 * Porta a TaskVerificarEdi: vinculos SFTP ativos = EDI esperado;
 * `arquivos.created_at` na janela D 03:00 → D+1 02:59 = chegou.
 *
 * Chegar nao e concluir: cada esperado recebe o estado do que chegou
 * (concluido, na fila, pendente ou erro), e `nao_chegou` fica reservado
 * para quem nao tem nenhum arquivo util na janela.
 *
 * Um periodo e a soma dos dias: cada dia tem seu proprio esperado e sua
 * propria janela, porque e assim que o gateway coleta.
 */
const EDI_REF_OVERRIDE: Record<number, string[]> = {
  18: ["EDI_PAGBANK_FINANCEIRO", "EDI_PAGBANK_LIBERACAO", "EDI_PAGBANK_SALDOS", "EDI_PAGBANK_TRANSACIONAL"],
  19: ["EDI_GLOBAL"],
  22: ["EDI_SAFRA"],
};

const EDI_SEM_FDS = ["EDI_SAFRA", "EDI_WORLDPAY"];

export type EstadoEdi = "concluido" | "na_fila" | "pendente" | "erro" | "nao_chegou";

/** Estado de um esperado que chegou e ainda nao concluiu. */
export type EstadoEmAberto = Exclude<EstadoEdi, "nao_chegou" | "concluido">;

export type EdiFaltando = {
  dia: string;
  ediRef: string;
  ultimoRecebido: string | null;
  /** Arquivos `file_empty` na janela: chegou sem conteudo, nao conta como chegada. */
  vazios: number;
  horario?: string | null;
  atrasado?: boolean;
};

export type EdiEmAberto = {
  dia: string;
  ediRef: string;
  estado: EstadoEmAberto;
  arquivos: number;
  ultimoRecebido: string | null;
  horario?: string | null;
};

export type PendenciaCliente = {
  customerId: number;
  empresa: string | null;
  /** Esperados sem nenhum arquivo util na janela do dia. */
  faltando: EdiFaltando[];
  /** Esperados que chegaram e nao concluiram. */
  emAberto: EdiEmAberto[];
};

export type ResumoEdi = {
  ediRef: string;
  esperados: number;
  recebidos: number;
  concluidos: number;
  naFila: number;
  pendentes: number;
  comErro: number;
  faltando: number;
  puladosFds: number;
};

export type ResumoCliente = {
  customerId: number;
  empresa: string | null;
  refs: string[];
  esperados: number;
  recebidos: number;
  concluidos: number;
  naFila: number;
  pendentes: number;
  comErro: number;
  faltando: number;
};

export type VerificacaoEdi = {
  periodo: Periodo;
  dias: string[];
  totalCustomers: number;
  totalSemPendencia: number;
  totalComPendencia: number;
  pendencias: PendenciaCliente[];
  porEdi: ResumoEdi[];
  clientes: ResumoCliente[];
};

type Vinculo = {
  customers_id: number;
  codigo_adquirente: number;
};

export type ChegadaEdi = {
  concluidos: number;
  naFila: number;
  pendentes: number;
  erros: number;
  vazios: number;
  /** Arquivos uteis, ou seja sem contar `file_empty`. */
  total: number;
};

/** Chegadas na chave `dia|cliente|ediRef`. */
type Chegadas = Map<string, ChegadaEdi>;

function chave(dia: string, customerId: number, ediRef: string): string {
  return `${dia}|${customerId}|${ediRef}`;
}

function chegadaVazia(): ChegadaEdi {
  return { concluidos: 0, naFila: 0, pendentes: 0, erros: 0, vazios: 0, total: 0 };
}

/** Erro e fila vencem conclusao: o que ainda exige acao continua visivel. */
export function estadoDaChegada(chegada: ChegadaEdi | undefined): EstadoEdi {
  if (!chegada || chegada.total === 0) return "nao_chegou";
  if (chegada.erros > 0) return "erro";
  if (chegada.naFila > 0) return "na_fila";
  if (chegada.pendentes > 0) return "pendente";
  return "concluido";
}

export function isFimDeSemana(dataRef: string): boolean {
  const dia = new Date(`${dataRef}T12:00:00Z`).getUTCDay();
  const iso = dia === 0 ? 7 : dia;
  return iso >= 6;
}

export function resolverEdiRefs(codigo: number, nomes: Map<number, string>): string[] {
  const override = EDI_REF_OVERRIDE[codigo];
  if (override) return override;
  const nome = nomes.get(codigo) || "";
  const primeiro = nome.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  return [`EDI_${primeiro}`];
}

export function montarEdisEsperados(vinculos: Vinculo[], nomes: Map<number, string>): Map<number, string[]> {
  const mapa = new Map<number, string[]>();

  for (const vinculo of vinculos) {
    const refs = resolverEdiRefs(vinculo.codigo_adquirente, nomes);
    const lista = mapa.get(vinculo.customers_id) ?? [];
    for (const ref of refs) {
      if (!lista.includes(ref)) lista.push(ref);
    }
    mapa.set(vinculo.customers_id, lista);
  }

  return mapa;
}

/** Fim de semana so dispensa o esperado que nao chegou: fila e erro seguem valendo. */
function dispensadoNoFds(ediRef: string, estado: EstadoEdi, isFds: boolean): boolean {
  return isFds && EDI_SEM_FDS.includes(ediRef) && estado === "nao_chegou";
}

export function identificarPendencias(
  dias: string[],
  customerIds: number[],
  edisPorCustomer: Map<number, string[]>,
  chegadas: Chegadas,
  ultimoRecebido: Map<string, string>,
): PendenciaCliente[] {
  const pendencias: PendenciaCliente[] = [];

  for (const cid of customerIds) {
    const edisEsperados = edisPorCustomer.get(cid);
    if (!edisEsperados) continue;

    const faltando: EdiFaltando[] = [];
    const emAberto: EdiEmAberto[] = [];

    for (const dia of dias) {
      const isFds = isFimDeSemana(dia);

      for (const ediRef of edisEsperados) {
        const chegada = chegadas.get(chave(dia, cid, ediRef));
        const estado = estadoDaChegada(chegada);
        if (estado === "concluido" || dispensadoNoFds(ediRef, estado, isFds)) continue;

        if (estado === "nao_chegou") {
          faltando.push({
            dia,
            ediRef,
            ultimoRecebido: ultimoRecebido.get(`${cid}|${ediRef}`) ?? null,
            vazios: chegada?.vazios ?? 0,
          });
          continue;
        }

        emAberto.push({
          dia,
          ediRef,
          estado,
          arquivos: chegada?.total ?? 0,
          ultimoRecebido: ultimoRecebido.get(`${cid}|${ediRef}`) ?? null,
        });
      }
    }

    if (faltando.length > 0 || emAberto.length > 0) {
      pendencias.push({ customerId: cid, empresa: null, faltando, emAberto });
    }
  }

  return pendencias;
}

function resumirPorEdi(dias: string[], edisPorCustomer: Map<number, string[]>, chegadas: Chegadas): ResumoEdi[] {
  const mapa = new Map<string, ResumoEdi>();

  for (const [cid, refs] of edisPorCustomer) {
    for (const ediRef of refs) {
      const atual = mapa.get(ediRef) ?? {
        ediRef,
        esperados: 0,
        recebidos: 0,
        concluidos: 0,
        naFila: 0,
        pendentes: 0,
        comErro: 0,
        faltando: 0,
        puladosFds: 0,
      };

      for (const dia of dias) {
        atual.esperados += 1;

        const estado = estadoDaChegada(chegadas.get(chave(dia, cid, ediRef)));
        if (estado !== "nao_chegou") atual.recebidos += 1;

        if (estado === "concluido") atual.concluidos += 1;
        else if (estado === "erro") atual.comErro += 1;
        else if (estado === "na_fila") atual.naFila += 1;
        else if (estado === "pendente") atual.pendentes += 1;
        else if (dispensadoNoFds(ediRef, estado, isFimDeSemana(dia))) atual.puladosFds += 1;
        else atual.faltando += 1;
      }

      mapa.set(ediRef, atual);
    }
  }

  return [...mapa.values()].sort((a, b) => b.faltando - a.faltando || a.ediRef.localeCompare(b.ediRef));
}

function refDaReferencia(referencia: string, ediRefs: string[]): string | null {
  return ediRefs.find((ref) => referencia.startsWith(ref)) ?? null;
}

function resumirCliente(
  dias: string[],
  cid: number,
  refs: string[],
  empresa: string | null,
  chegadas: Chegadas,
): ResumoCliente {
  const resumo: ResumoCliente = {
    customerId: cid,
    empresa,
    refs,
    esperados: refs.length * dias.length,
    recebidos: 0,
    concluidos: 0,
    naFila: 0,
    pendentes: 0,
    comErro: 0,
    faltando: 0,
  };

  for (const dia of dias) {
    const isFds = isFimDeSemana(dia);

    for (const ref of refs) {
      const estado = estadoDaChegada(chegadas.get(chave(dia, cid, ref)));
      if (estado !== "nao_chegou") resumo.recebidos += 1;

      if (estado === "concluido") resumo.concluidos += 1;
      else if (estado === "erro") resumo.comErro += 1;
      else if (estado === "na_fila") resumo.naFila += 1;
      else if (estado === "pendente") resumo.pendentes += 1;
      else if (!dispensadoNoFds(ref, estado, isFds)) resumo.faltando += 1;
    }
  }

  return resumo;
}

export const verificarEdiDoPeriodo = cache(
  async (periodo: Periodo, customerId?: number): Promise<VerificacaoEdi> => {
    await connection();

    const dias = diasDoPeriodo(periodo);

    const vinculos = await queryAuth<Vinculo>(
      customerId
        ? `SELECT customers_id, codigo_adquirente
         FROM adquirentes_sftp
         WHERE deleted_at IS NULL
           AND situacao = 1
           AND customers_id = ?
         ORDER BY customers_id ASC`
        : `SELECT customers_id, codigo_adquirente
         FROM adquirentes_sftp
         WHERE deleted_at IS NULL
           AND situacao = 1
           AND customers_id != 0
         ORDER BY customers_id ASC`,
      customerId ? [customerId] : [],
    );

    if (vinculos.length === 0) {
      return {
        periodo,
        dias,
        totalCustomers: 0,
        totalSemPendencia: 0,
        totalComPendencia: 0,
        pendencias: [],
        porEdi: [],
        clientes: [],
      };
    }

    const customerIds = [...new Set(vinculos.map((r) => Number(r.customers_id)))];
    const codigosUnicos = [...new Set(vinculos.map((r) => Number(r.codigo_adquirente)))];

    const [nomesRows, empresas] = await Promise.all([
      query<{ code: number; name: string }>(`SELECT code, name FROM acquirer_list WHERE code IN (?)`, [codigosUnicos]),
      queryAuth<{ id: number; razao_social: string | null }>(
        `SELECT id, razao_social FROM empresas WHERE id IN (?)`,
        [customerIds],
      ),
    ]);
    const nomes = new Map(nomesRows.map((r) => [Number(r.code), String(r.name ?? "")]));
    const nomesEmpresa = new Map(empresas.map((e) => [Number(e.id), e.razao_social ?? null]));

    const edisPorCustomer = montarEdisEsperados(
      vinculos.map((v) => ({
        customers_id: Number(v.customers_id),
        codigo_adquirente: Number(v.codigo_adquirente),
      })),
      nomes,
    );
    const ediRefs = [...new Set(vinculos.flatMap((r) => resolverEdiRefs(Number(r.codigo_adquirente), nomes)))];

    const chegadas: Chegadas = new Map();
    const ultimoRecebido = new Map<string, string>();

    if (ediRefs.length > 0) {
      const likes = ediRefs.map(() => "referencia LIKE ?").join(" OR ");
      const likeParams = ediRefs.map((ref) => `${ref}%`);
      const { inicio, fim } = janelaEdi(periodo);

      // Agrupado por dia e estado cru: um mes de EDI de 30 subs sao milhares de
      // linhas, e a classificacao continua no JS para nao duplicar regra.
      const noPeriodo = (await chegadasLocal(customerIds, likeParams, inicio, fim)) ?? await queryAuth<{
        customers_id: number;
        referencia: string;
        processado: number | null;
        situacao: string | null;
        dia_ref: string;
        qtd: number;
      }>(
        `SELECT customers_id, referencia, processado, situacao,
              ${sqlDiaRef()} AS dia_ref, COUNT(*) AS qtd
       FROM arquivos
       WHERE customers_id IN (?)
         AND (${likes})
         AND created_at >= ?
         AND created_at <= ?
         AND deleted_at IS NULL
       GROUP BY customers_id, referencia, processado, situacao, dia_ref`,
        [customerIds, ...likeParams, inicio, fim],
      );

      for (const row of noPeriodo) {
        const ref = refDaReferencia(String(row.referencia ?? ""), ediRefs);
        if (!ref) continue;
        const dia = String(row.dia_ref ?? "").slice(0, 10);
        if (!dia) continue;

        const alvo = chave(dia, Number(row.customers_id), ref);
        const chegada = chegadas.get(alvo) ?? chegadaVazia();
        const estado = classificarArquivo(row.processado, row.situacao);
        const qtd = Number(row.qtd) || 0;

        if (estado === "vazio") {
          chegada.vazios += qtd;
        } else {
          chegada.total += qtd;
          if (estado === "concluido") chegada.concluidos += qtd;
          else if (estado === "na_fila") chegada.naFila += qtd;
          else if (estado === "pendente") chegada.pendentes += qtd;
          else chegada.erros += qtd;
        }
        chegadas.set(alvo, chegada);
      }

      const limiteInferior = `${somarDias(periodo.de, -89)} 03:00:00`;
      const ultimos = (await ultimosLocal(customerIds, likeParams, limiteInferior)) ?? await queryAuth<{ customers_id: number; referencia: string; ultimo_recebido: string }>(
        `SELECT customers_id, referencia, MAX(created_at) AS ultimo_recebido
       FROM arquivos
       WHERE customers_id IN (?)
         AND (${likes})
         AND created_at >= ?
         AND deleted_at IS NULL
         AND LOWER(IFNULL(situacao, '')) <> 'file_empty'
       GROUP BY customers_id, referencia`,
        [customerIds, ...likeParams, limiteInferior],
      );

      for (const row of ultimos) {
        const ref = refDaReferencia(String(row.referencia ?? ""), ediRefs);
        if (!ref) continue;
        const alvo = `${Number(row.customers_id)}|${ref}`;
        const data = String(row.ultimo_recebido ?? "");
        if (!ultimoRecebido.has(alvo) || data > (ultimoRecebido.get(alvo) ?? "")) {
          ultimoRecebido.set(alvo, data);
        }
      }
    }

    const pendencias = identificarPendencias(dias, customerIds, edisPorCustomer, chegadas, ultimoRecebido);
    for (const pendencia of pendencias) {
      pendencia.empresa = nomesEmpresa.get(pendencia.customerId) ?? null;
    }

    const clientes: ResumoCliente[] = customerIds
      .filter((cid) => edisPorCustomer.has(cid))
      .map((cid) =>
        resumirCliente(dias, cid, edisPorCustomer.get(cid) ?? [], nomesEmpresa.get(cid) ?? null, chegadas),
      );

    const totalCustomers = clientes.length;

    return {
      periodo,
      dias,
      totalCustomers,
      totalSemPendencia: totalCustomers - pendencias.length,
      totalComPendencia: pendencias.length,
      pendencias,
      porEdi: resumirPorEdi(dias, edisPorCustomer, chegadas),
      clientes,
    };
  },
);
