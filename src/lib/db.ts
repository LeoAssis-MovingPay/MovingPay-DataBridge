import mysql from "mysql2/promise";

type PoolKind = "customer" | "auth";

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

async function queryPool<T>(kind: PoolKind, sql: string, params: unknown[]): Promise<T[]> {
  try {
    const [rows] = await getPool(kind).query(sql, params);
    return rows as T[];
  } catch (error) {
    if (error instanceof DbUnavailableError) throw error;
    throw new DbUnavailableError(error);
  }
}

/** Customer / ebdb — `acquirer_list`, `movimento_edi`. */
export function query<T>(sql: string, params: unknown[]): Promise<T[]> {
  return queryPool<T>("customer", sql, params);
}

/** Autenticacao — `adquirentes_sftp`, `arquivos`, `empresas`. */
export function queryAuth<T>(sql: string, params: unknown[]): Promise<T[]> {
  return queryPool<T>("auth", sql, params);
}

