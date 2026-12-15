import { connection } from "next/server";
import { cache } from "react";
import { DbUnavailableError, queryAuth } from "@/lib/db";
import { memoTtl } from "@/lib/memo";

export type Subadquirente = {
  id: number;
  nome: string;
  documento: string | null;
};

function codigoMysql(erro: unknown): string {
  const cause = erro instanceof DbUnavailableError ? erro.cause : erro;
  if (cause && typeof cause === "object" && "code" in cause) {
    return String((cause as { code?: string }).code ?? "");
  }
  return "";
}

const listarSubadquirentesInterno = async (): Promise<Subadquirente[]> => {
  await connection();

  try {
    const rows = await queryAuth<{ id: number; razao_social: string | null; cpf_cnpj: string | null }>(
      `SELECT e.id, e.razao_social, e.cpf_cnpj
       FROM empresas e
       WHERE e.id IN (
         SELECT DISTINCT customers_id
         FROM adquirentes_sftp
         WHERE deleted_at IS NULL
           AND situacao = 1
           AND customers_id != 0
       )
       ORDER BY e.razao_social ASC, e.id ASC`,
      [],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      nome: r.razao_social?.trim() || `Cliente ${r.id}`,
      documento: r.cpf_cnpj ?? null,
    }));
  } catch (erro) {
    if (codigoMysql(erro) !== "ER_BAD_FIELD_ERROR") throw erro;
    const rows = await queryAuth<{ customers_id: number }>(
      `SELECT DISTINCT customers_id
       FROM adquirentes_sftp
       WHERE deleted_at IS NULL
         AND situacao = 1
         AND customers_id != 0
       ORDER BY customers_id ASC`,
      [],
    );
    return rows.map((r) => ({
      id: Number(r.customers_id),
      nome: `Cliente ${r.customers_id}`,
      documento: null,
    }));
  }
};

const subsMemo = memoTtl(600_000, () => "subs", listarSubadquirentesInterno, { nome: "Subadquirentes" });

export const listarSubadquirentes = cache(() => subsMemo());
