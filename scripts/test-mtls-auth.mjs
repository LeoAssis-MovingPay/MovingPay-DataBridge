import { readFileSync } from "node:fs";
import https from "node:https";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2];
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}

const cert = readFileSync("certs/client.pem");
const key = readFileSync("certs/client.key");

function httpsReq(url, { method = "GET", headers = {}, body } = {}) {
  const alvo = new URL(url);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: alvo.hostname,
        port: 443,
        path: `${alvo.pathname}${alvo.search}`,
        method,
        servername: alvo.hostname,
        headers: { Host: alvo.hostname, ...headers },
        cert,
        key,
      },
      (res) => {
        const pedacos = [];
        res.on("data", (c) => pedacos.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"], text: Buffer.concat(pedacos).toString("utf8") }),
        );
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

const tokenUrl = env.EDI_API_TOKEN_URL;
const body = new URLSearchParams({
  grant_type: "client_credentials",
  client_id: env.EDI_MTLS_CLIENT_ID,
  client_secret: env.EDI_MTLS_CLIENT_SECRET,
}).toString();

const tokenRes = await httpsReq(tokenUrl, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", "Content-Length": String(Buffer.byteLength(body)) },
  body,
});
console.log("tokenStatus", tokenRes.status, "type", tokenRes.type, "len", tokenRes.text.length);

let access = "";
try {
  const json = JSON.parse(tokenRes.text);
  access = json.access_token ?? "";
  console.log("tokenOk", Boolean(access), "expIn", json.expires_in ?? null);
  if (access) {
    const payload = JSON.parse(Buffer.from(access.split(".")[1], "base64url").toString("utf8"));
    console.log("claims", {
      azp: payload.azp,
      aud: payload.aud,
      typ: payload.typ,
      customerId: payload.customerId ?? null,
      customerDocumentNumber: payload.customerDocumentNumber ?? null,
    });
  }
} catch {
  console.log("tokenBody", tokenRes.text.slice(0, 180).replace(/\s+/g, " "));
}

if (!access) process.exit(1);

const api = await httpsReq(
  "https://api-backoffice.movingpay.com.br/api/v3/arquivos?start_date=2026-09-16+00:00:00&finish_date=2026-09-16+23:59:59&limit=1&page=1&visualizarArquivos=1&view_my_reports=1",
  { headers: { Authorization: `Bearer ${access}`, Accept: "application/json" } },
);
console.log("apiStatus", api.status, "type", api.type, "trecho", api.text.slice(0, 200).replace(/\s+/g, " "));
