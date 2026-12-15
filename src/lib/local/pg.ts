import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { mensagemDeErro, registrar } from "@/lib/registro";

/**
 * Banco local do DataBridge (Postgres `databridge` no monitor-postgres).
 * Ligado só quando DATABRIDGE_PG_URL existe; sem ele, tudo continua lendo do réplica como antes.
 */

// Datas como texto, iguais às do mysql2 (dateStrings): "AAAA-MM-DD HH:MM:SS" e "AAAA-MM-DD".
pg.types.setTypeParser(1114, (v) => v); // timestamp
pg.types.setTypeParser(1082, (v) => v); // date
pg.types.setTypeParser(20, (v) => Number(v)); // bigint (COUNT/SUM)
pg.types.setTypeParser(1700, (v) => Number(v)); // numeric

const g = globalThis as unknown as { __databridgePg?: pg.Pool; __databridgeMigrado?: Promise<void> };

function url(): string {
  return (process.env.DATABRIDGE_PG_URL ?? "").replace(/^["']|["']$/g, "").trim();
}

export function localConfigurado(): boolean {
  return Boolean(url());
}

function pool(): pg.Pool {
  if (!g.__databridgePg) {
    g.__databridgePg = new pg.Pool({ connectionString: url(), max: 6, idleTimeoutMillis: 60_000, connectionTimeoutMillis: 10_000 });
    g.__databridgePg.on("error", (e) => registrar("erro", "banco local", mensagemDeErro(e)));
  }
  return g.__databridgePg;
}

export async function pgQuery<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool().query(sql, params as unknown[]);
  return r.rows as T[];
}

/** Executa `fn` numa transação (BEGIN/COMMIT, ROLLBACK se der erro). */
export async function pgTransacao<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

/** Aplica db/*.sql em ordem, uma vez cada (tabela schema_migracoes). */
export function migrar(): Promise<void> {
  g.__databridgeMigrado ??= (async () => {
    await pgQuery(`CREATE TABLE IF NOT EXISTS schema_migracoes (nome text PRIMARY KEY, aplicado_em timestamptz NOT NULL DEFAULT now())`);
    const feitas = new Set((await pgQuery<{ nome: string }>(`SELECT nome FROM schema_migracoes`)).map((r) => r.nome));
    const pasta = join(process.cwd(), "db");
    const arquivos = readdirSync(pasta)
      .filter((f) => /^\d+_.*\.sql$/.test(f))
      .sort();
    for (const f of arquivos) {
      if (feitas.has(f)) continue;
      const sql = readFileSync(join(pasta, f), "utf8");
      await pgTransacao(async (c) => {
        await c.query(sql);
        await c.query(`INSERT INTO schema_migracoes (nome) VALUES ($1)`, [f]);
      });
      registrar("info", "banco local", `Migração aplicada: ${f}`);
    }
  })().catch((e) => {
    g.__databridgeMigrado = undefined;
    throw e;
  });
  return g.__databridgeMigrado;
}
