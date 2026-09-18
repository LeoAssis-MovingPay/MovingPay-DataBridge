import fs from "node:fs";
import mysql from "mysql2/promise";

const env = {};
for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!match) continue;
  let value = match[2];
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  env[match[1]] = value;
}

const password = env.EDI_DB_PASSWORD ?? "";
console.log(
  "host",
  env.EDI_DB_HOST,
  "user",
  env.EDI_DB_USER,
  "senhaChars",
  password.length,
  "pct",
  password.includes("%"),
);

try {
  const connection = await mysql.createConnection({
    host: env.EDI_DB_HOST,
    port: Number(env.EDI_DB_PORT),
    user: env.EDI_DB_USER,
    password,
    database: env.EDI_DB_DATABASE,
    connectTimeout: 15000,
    ssl: { rejectUnauthorized: false },
  });
  const [rows] = await connection.query("SELECT 1 AS ok");
  console.log("OK", rows[0].ok);
  await connection.end();
} catch (error) {
  console.log("ERRO", error.code ?? "", error.message);
  process.exitCode = 1;
}
