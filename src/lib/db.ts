import mysql from "mysql2/promise";
import { mensagemDeErro, registrar } from "@/lib/registro";

export type PoolKind = "customer" | "auth";

const pools: Partial<Record<PoolKind, mysql.Pool>> = {};

function envPassword(key: string): string {
  let value = process.env[key] ?? "";
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return value;
}

function poolOptions(kind: PoolKind): mysql.PoolOptions {
  const prefix = kind === "auth" ? "EDI_DB_AUTH" : "EDI_DB";
  const host = process.env[`${prefix}_HOST`];
  const user = process.env[`${prefix}_USER`];
  const database = process.env[`${prefix}_DATABASE`];

  if (!host || !user || !database) {
    throw new DbUnavailableError(
      new Error(`Preencha ${prefix}_HOST, ${prefix}_USER e ${prefix}_DATABASE no .env.local.`),
    );
  }

  const ssl = process.env[`${prefix}_SSL`] === "true" ? { rejectUnauthorized: false } : undefined;

  return {
    host,
    port: Number(process.env[`${prefix}_PORT`] ?? 33306),
    user,
    password: envPassword(`${prefix}_PASSWORD`),
    database,
	enableCleartextPlugin: true,
    waitForConnections: true,
    connectionLimit: Number(process.env.EDI_DB_POOL ?? 8),
    connectTimeout: Number(process.env.EDI_DB_CONNECT_TIMEOUT ?? 15000),
    dateStrings: true,
    timezone: "Z",
    ssl,
  };
}

function getPool(kind: PoolKind): mysql.Pool {
  const atual = pools[kind];
  if (atual) return atual;
  const criado = mysql.createPool(poolOptions(kind));
  pools[kind] = criado;
  return criado;
}

export class DbUnavailableError extends Error {
  constructor(readonly cause: unknown) {
    super("Nao foi possivel consultar o banco de EDI.");
    this.name = "DbUnavailableError";
  }
}

const ORIGEM: Record<PoolKind, string> = { customer: "banco · réplica", auth: "banco · auth" };
const LENTA_MS = 5000;
const JANELA_MS = 15 * 60_000;

/** Últimas consultas por banco (fora o SELECT 1 do monitoramento), para a contagem no Monitoramento. */
const historico = (globalThis as unknown as { __databridgeConsultas?: Record<PoolKind, { em: number; ms: number }[]> }).__databridgeConsultas ??= {
  customer: [],
  auth: [],
};

function anotar(kind: PoolKind, sql: string, ms: number) {
  if (sql === "SELECT 1") return;
  const lista = historico[kind];
  const agora = Date.now();
  lista.push({ em: agora, ms });
  while (lista.length && lista[0].em < agora - JANELA_MS) lista.shift();
}

export function contagemConsultas(kind: PoolKind): { total: number; lentas: number; segundos: number } {
  const desde = Date.now() - JANELA_MS;
  const lista = historico[kind].filter((c) => c.em >= desde);
  return {
    total: lista.length,
    lentas: lista.filter((c) => c.ms > LENTA_MS).length,
    segundos: Math.round(lista.reduce((s, c) => s + c.ms, 0) / 1000),
  };
}

async function queryPool<T>(kind: PoolKind, sql: string, params: unknown[]): Promise<T[]> {
  const inicio = performance.now();
  try {
    const [rows] = await getPool(kind).query(sql, params);
    const ms = performance.now() - inicio;
    anotar(kind, sql, ms);
    if (ms > LENTA_MS) {
      registrar("aviso", ORIGEM[kind], `Consulta lenta: ${sql.replace(/\s+/g, " ").trim().slice(0, 120)}`, ms);
    }
    return rows as T[];
  } catch (error) {
    registrar("erro", ORIGEM[kind], mensagemDeErro(error instanceof DbUnavailableError ? error.cause : error), performance.now() - inicio);
    if (error instanceof DbUnavailableError) throw error;
    throw new DbUnavailableError(error);
  }
}

export type InfoBanco = {
  kind: PoolKind;
  configurado: boolean;
  host: string;
  porta: number;
  database: string;
  alvo: string;
  limite: number;
  emUso: number | null;
  abertas: number | null;
};

/** O que a tela de monitoramento mostra de cada conexão (sem senha nem usuário completo). */
export function infoBanco(kind: PoolKind): InfoBanco {
  const prefix = kind === "auth" ? "EDI_DB_AUTH" : "EDI_DB";
  const user = process.env[`${prefix}_USER`]?.replace(/^["']|["']$/g, "") ?? "";
  const pool = pools[kind] as unknown as
    | { pool?: { _allConnections?: { length: number }; _freeConnections?: { length: number } } }
    | undefined;
  const todas = pool?.pool?._allConnections?.length;
  const livres = pool?.pool?._freeConnections?.length;
  return {
    kind,
    configurado: Boolean(process.env[`${prefix}_HOST`] && user && process.env[`${prefix}_DATABASE`]),
    host: process.env[`${prefix}_HOST`] ?? "",
    porta: Number(process.env[`${prefix}_PORT`] ?? 33306),
    database: process.env[`${prefix}_DATABASE`] ?? "",
    alvo: user.includes("#") ? user.slice(user.indexOf("#") + 1) : "",
    limite: Number(process.env.EDI_DB_POOL ?? 8),
    emUso: todas != null && livres != null ? todas - livres : null,
    abertas: todas ?? null,
  };
}

/** `SELECT 1` cronometrado, pelo mesmo pool que o app usa. */
export async function pingBanco(kind: PoolKind): Promise<number> {
  const inicio = performance.now();
  await queryPool(kind, "SELECT 1", []);
  return performance.now() - inicio;
}

/** Customer / ebdb — `acquirer_list`, `movimento_edi`. */
export function query<T>(sql: string, params: unknown[]): Promise<T[]> {
  return queryPool<T>("customer", sql, params);
}

/** Autenticacao — `adquirentes_sftp`, `arquivos`, `empresas`. */
export function queryAuth<T>(sql: string, params: unknown[]): Promise<T[]> {
  return queryPool<T>("auth", sql, params);
}

