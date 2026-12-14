import { mensagemDeErro, registrar } from "@/lib/registro";
import { existsSync, readFileSync } from "node:fs";
import https from "node:https";
import { resolve } from "node:path";

function envPath(key: string, fallback: string): string {
  const bruto = process.env[key]?.trim();
  return resolve(/*turbopackIgnore: true*/ process.cwd(), bruto || fallback);
}

export function mtlsCertPath(): string {
  return envPath("EDI_API_CERT", "certs/client.pem");
}

export function mtlsKeyPath(): string {
  return envPath("EDI_API_KEY", "certs/client.key");
}

export function mtlsPronto(): boolean {
  return existsSync(mtlsCertPath()) && existsSync(mtlsKeyPath());
}

export function mtlsTlsOptions(): { cert: Buffer; key: Buffer } | undefined {
  if (!mtlsPronto()) return undefined;
  return {
    cert: readFileSync(mtlsCertPath()),
    key: readFileSync(mtlsKeyPath()),
  };
}

function headersPublicos(origem: Headers | NodeJS.Dict<string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  const entries =
    typeof (origem as Headers).forEach === "function"
      ? [...(origem as Headers).entries()]
      : Object.entries(origem as NodeJS.Dict<string | string[] | undefined>).map(([k, v]) => [
          k,
          Array.isArray(v) ? v.join(",") : (v ?? ""),
        ]);

  for (const [k, v] of entries) {
    const key = String(k).toLowerCase();
    if (/authorization|cookie|set-cookie|token|secret/i.test(key)) continue;
    if (key === "server" || key === "via" || key === "x-cache" || key === "content-type" || key === "content-length") {
      out[key] = String(v);
    }
  }
  return out;
}

export async function fetchComMtls(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; text: string; headers: Record<string, string> }> {
  const tls = mtlsTlsOptions();
  const method = init.method ?? "GET";
  const headers = { ...init.headers };

  if (!tls) {
    const resposta = await fetch(url, {
      method,
      headers,
      body: init.body,
      cache: "no-store",
    });
    return {
      status: resposta.status,
      text: await resposta.text(),
      headers: headersPublicos(resposta.headers),
    };
  }

  return new Promise((resolvePromise, reject) => {
    const alvo = new URL(url);
    if (init.body && !headers["Content-Length"]) {
      headers["Content-Length"] = String(Buffer.byteLength(init.body));
    }
    if (!headers.Host && !headers.host) {
      headers.Host = alvo.host;
    }

    const req = https.request(
      {
        hostname: alvo.hostname,
        port: alvo.port || 443,
        path: `${alvo.pathname}${alvo.search}`,
        method,
        servername: alvo.hostname,
        headers,
        cert: tls.cert,
        key: tls.key,
      },
      (res) => {
        const pedacos: Buffer[] = [];
        res.on("data", (c) => pedacos.push(c));
        res.on("end", () => {
          resolvePromise({
            status: res.statusCode ?? 0,
            text: Buffer.concat(pedacos).toString("utf8"),
            headers: headersPublicos(res.headers),
          });
        });
      },
    );
    req.on("error", (erro) => {
      registrar("erro", "api-backoffice", `${method} ${alvo.pathname}: ${mensagemDeErro(erro)}`);
      reject(erro);
    });
    if (init.body) req.write(init.body);
    req.end();
  });
}
