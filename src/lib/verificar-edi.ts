import { connection } from "next/server";
import { cache } from "react";
import { query, queryAuth } from "@/lib/db";
import { somarDias } from "@/lib/edi";

/**
 * Porta a TaskVerificarEdi: vinculos SFTP ativos = EDI esperado;
 * `arquivos.created_at` na janela D 03:00 → D+1 02:59 = chegou.
 */
const EDI_REF_OVERRIDE: Record<number, string[]> = {
  18: ["EDI_PAGBANK_FINANCEIRO", "EDI_PAGBANK_LIBERACAO", "EDI_PAGBANK_SALDOS", "EDI_PAGBANK_TRANSACIONAL"],
  19: ["EDI_GLOBAL"],
  22: ["EDI_SAFRA"],
};

const EDI_SEM_FDS = ["EDI_SAFRA", "EDI_WORLDPAY"];

export type EdiFaltando = {
  ediRef: string;
  ultimoRecebido: string | null;
};

export type PendenciaCliente = {
  customerId: number;
  empresa: string | null;
  faltando: EdiFaltando[];
};

export type ResumoEdi = {
  ediRef: string;
  esperados: number;
  recebidos: number;
  faltando: number;
  puladosFds: number;
};

export type ResumoCliente = {
  customerId: number;
  empresa: string | null;
  refs: string[];
  esperados: number;
  recebidos: number;
  faltando: number;
};

export type VerificacaoEdi = {
  dataRef: string;
  isFds: boolean;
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

export function identificarPendencias(
  customerIds: number[],
  edisPorCustomer: Map<number, string[]>,
  recebidos: Set<string>,
  ultimoRecebido: Map<string, string>,
  isFds: boolean,
): PendenciaCliente[] {
  const pendencias: PendenciaCliente[] = [];

  for (const cid of customerIds) {
    const edisEsperados = edisPorCustomer.get(cid);
    if (!edisEsperados) continue;

    const faltando = edisEsperados
      .filter((ediRef) => {
        if (recebidos.has(`${cid}|${ediRef}`)) return false;
        if (isFds && EDI_SEM_FDS.includes(ediRef)) return false;
        return true;
      })
      .map((ediRef) => ({
        ediRef,
        ultimoRecebido: ultimoRecebido.get(`${cid}|${ediRef}`) ?? null,
      }));

    if (faltando.length > 0) {
      pendencias.push({ customerId: cid, empresa: null, faltando });
    }
  }

  return pendencias;
}

function resumirPorEdi(
  edisPorCustomer: Map<number, string[]>,
  recebidos: Set<string>,
  isFds: boolean,
): ResumoEdi[] {
  const mapa = new Map<string, ResumoEdi>();

  for (const [cid, refs] of edisPorCustomer) {
    for (const ediRef of refs) {
      const atual = mapa.get(ediRef) ?? {
        ediRef,
        esperados: 0,
        recebidos: 0,
        faltando: 0,
        puladosFds: 0,
      };
      atual.esperados += 1;
      if (recebidos.has(`${cid}|${ediRef}`)) {
        atual.recebidos += 1;
      } else if (isFds && EDI_SEM_FDS.includes(ediRef)) {
        atual.puladosFds += 1;
      } else {
        atual.faltando += 1;
      }
      mapa.set(ediRef, atual);
    }
  }

  return [...mapa.values()].sort((a, b) => b.faltando - a.faltando || a.ediRef.localeCompare(b.ediRef));
}

function chaveRecebido(customersId: number, referencia: string, ediRefs: string[]): string | null {
  const matched = ediRefs.find((ref) => referencia.startsWith(ref));
  return matched ? `${customersId}|${matched}` : null;
}

export const verificarEdiDoDia = cache(async (dataRef: string, customerId?: number): Promise<VerificacaoEdi> => {
  await connection();

  const isFds = isFimDeSemana(dataRef);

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
      dataRef,
      isFds,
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

  const recebidos = new Set<string>();
  const ultimoRecebido = new Map<string, string>();

  if (ediRefs.length > 0) {
    const likes = ediRefs.map(() => "referencia LIKE ?").join(" OR ");
    const likeParams = ediRefs.map((ref) => `${ref}%`);
    const proximo = somarDias(dataRef, 1);

    const noDia = await queryAuth<{ customers_id: number; referencia: string }>(
      `SELECT customers_id, referencia
       FROM arquivos
       WHERE customers_id IN (?)
         AND (${likes})
         AND created_at >= ?
         AND created_at <= ?
         AND deleted_at IS NULL`,
      [customerIds, ...likeParams, `${dataRef} 03:00:00`, `${proximo} 02:59:59`],
    );

    for (const row of noDia) {
      const chave = chaveRecebido(Number(row.customers_id), String(row.referencia ?? ""), ediRefs);
      if (chave) recebidos.add(chave);
    }

    const faltandoIds = customerIds.filter((cid) =>
      (edisPorCustomer.get(cid) ?? []).some((ref) => {
        if (recebidos.has(`${cid}|${ref}`)) return false;
        if (isFds && EDI_SEM_FDS.includes(ref)) return false;
        return true;
      }),
    );

    if (faltandoIds.length) {
      const ultimos = await queryAuth<{ customers_id: number; referencia: string; ultimo_recebido: string }>(
        `SELECT customers_id, referencia, MAX(created_at) AS ultimo_recebido
         FROM arquivos
         WHERE customers_id IN (?)
           AND (${likes})
           AND created_at >= ?
           AND deleted_at IS NULL
         GROUP BY customers_id, referencia`,
        [faltandoIds, ...likeParams, `${somarDias(dataRef, -89)} 03:00:00`],
      );

      for (const row of ultimos) {
        const chave = chaveRecebido(Number(row.customers_id), String(row.referencia ?? ""), ediRefs);
        if (!chave) continue;
        const data = String(row.ultimo_recebido ?? "");
        if (!ultimoRecebido.has(chave) || data > (ultimoRecebido.get(chave) ?? "")) {
          ultimoRecebido.set(chave, data);
        }
      }
    }
  }

  const pendencias = identificarPendencias(customerIds, edisPorCustomer, recebidos, ultimoRecebido, isFds);
  for (const pendencia of pendencias) {
    pendencia.empresa = nomesEmpresa.get(pendencia.customerId) ?? null;
  }

  const clientes: ResumoCliente[] = customerIds
    .filter((cid) => edisPorCustomer.has(cid))
    .map((cid) => {
      const refs = edisPorCustomer.get(cid) ?? [];
      const faltandoN = refs.filter((ref) => {
        if (recebidos.has(`${cid}|${ref}`)) return false;
        if (isFds && EDI_SEM_FDS.includes(ref)) return false;
        return true;
      }).length;
      const pulados = refs.filter((ref) => isFds && EDI_SEM_FDS.includes(ref) && !recebidos.has(`${cid}|${ref}`)).length;
      return {
        customerId: cid,
        empresa: nomesEmpresa.get(cid) ?? null,
        refs,
        esperados: refs.length,
        recebidos: refs.length - faltandoN - pulados,
        faltando: faltandoN,
      };
    });

  const totalCustomers = clientes.length;

  return {
    dataRef,
    isFds,
    totalCustomers,
    totalSemPendencia: totalCustomers - pendencias.length,
    totalComPendencia: pendencias.length,
    pendencias,
    porEdi: resumirPorEdi(edisPorCustomer, recebidos, isFds),
    clientes,
  };
});
