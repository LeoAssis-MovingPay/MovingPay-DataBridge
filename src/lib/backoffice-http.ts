import {
  claimsParaDiagnostico,
  getBackofficeSessao,
  tokenEhMtls,
} from "@/lib/backoffice-token";
import { fetchComMtls, mtlsPronto } from "@/lib/mtls-fetch";

export class BackofficeHttpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "BackofficeHttpError";
  }
}

function baseUrl(): string {
  return (process.env.EDI_API_BASE_URL ?? "https://api-backoffice.movingpay.com.br").replace(/\/$/, "");
}

function customerId(claim?: string | number): string | undefined {
  const envId = process.env.EDI_API_CUSTOMER?.trim();
  if (envId) return envId;
  if (claim != null && String(claim).length) return String(claim);
  return undefined;
}

async function ipSaida(): Promise<string> {
  try {
    const resposta = await fetch("https://api.ipify.org?format=json", { cache: "no-store" });
    const json = (await resposta.json()) as { ip?: string };
    return json.ip ?? "?";
  } catch {
    return "?";
  }
}

let get401Ate = 0;

async function requestBackoffice<T>(opts: {
  method: "GET" | "PUT";
  path: string;
  query?: URLSearchParams;
  body?: unknown;
  customer?: string;
}): Promise<T> {
  if (opts.method === "GET" && Date.now() < get401Ate) {
    throw new BackofficeHttpError("API em 401 (cache da sessao).", 401);
  }

  const tokenManual = process.env.EDI_API_TOKEN?.trim();
  let sessao: Awaited<ReturnType<typeof getBackofficeSessao>> | null = null;
  let token = tokenManual;

  if (!token) {
    try {
      sessao = await getBackofficeSessao();
      token = sessao.token;
    } catch (erro) {
      throw new BackofficeHttpError(erro instanceof Error ? erro.message : String(erro));
    }
  }

  const customer = opts.customer?.trim() || customerId(sessao?.claims.customerId);
  const qs = opts.query?.toString();
  const url = `${baseUrl()}${opts.path}${qs ? `?${qs}` : ""}`;
  const headers: Record<string, string> = {
    Authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}`,
    Accept: "application/json",
    "Cache-Control": "no-cache",
  };
  if (customer) headers.Customer = customer;

  const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  if (body) headers["Content-Type"] = "application/json";

  async function ler(status: number, text: string): Promise<T> {
    if (status >= 200 && status < 300) {
      if (!text) return {} as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new BackofficeHttpError(`A API ${opts.path} nao devolveu JSON valido.`);
      }
    }
    if (status === 401) {
      if (opts.method === "GET") get401Ate = Date.now() + 10 * 60_000;
      const ip = opts.method === "PUT" ? await ipSaida() : "?";
      const reprocessar = opts.path.includes("/arquivos/reprocessar");
      throw new BackofficeHttpError(
        reprocessar
          ? `PUT /api/v3/arquivos/reprocessar voltou 401. O 200 do Manager usa a sessao de Suporte. Cole o Authorization dessa request em EDI_API_TOKEN no .env.local e reinicie o next. IP ${ip}. ${text.slice(0, 120)}`
          : [
              `API 401 em ${opts.path}. Liberar IP ${ip} no certificado.`,
              sessao
                ? tokenEhMtls(sessao.claims)
                  ? "JWT com audience mTLS"
                  : "JWT sem audience api-subacquirer-mtls"
                : "EDI_API_TOKEN",
              sessao ? claimsParaDiagnostico(sessao.claims) : "",
              text.slice(0, 160),
            ]
              .filter(Boolean)
              .join(" "),
        401,
      );
    }
    throw new BackofficeHttpError(`API ${status} em ${opts.path}: ${text.slice(0, 240)}`, status);
  }

  // PUT do Manager vai sem certificado de cliente; tenta assim primeiro.
  if (opts.method === "PUT") {
    try {
      const resposta = await fetch(url, { method: "PUT", headers, body, cache: "no-store" });
      if (resposta.ok || (resposta.status !== 401 && resposta.status !== 403) || !mtlsPronto()) {
        return ler(resposta.status, await resposta.text());
      }
    } catch {
      if (!mtlsPronto()) {
        throw new BackofficeHttpError(`Falha ao chamar ${opts.path} sem mTLS.`, 502);
      }
    }
  } else if (!mtlsPronto()) {
    throw new BackofficeHttpError(
      "O gateway api-backoffice exige mTLS. Cole certs/client.pem e reinicie o next.",
      401,
    );
  }

  const resposta = await fetchComMtls(url, { method: opts.method, headers, body });
  return ler(resposta.status, resposta.text);
}

export async function getBackofficeJson<T>(path: string, query: URLSearchParams): Promise<T> {
  return requestBackoffice<T>({ method: "GET", path, query });
}

export async function putBackofficeJson<T>(path: string, body: unknown, customer?: string): Promise<T> {
  return requestBackoffice<T>({ method: "PUT", path, body, customer });
}

export function linhasAdonis(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) return json as Record<string, unknown>[];
  if (json && typeof json === "object" && "data" in json) {
    const data = (json as { data?: unknown }).data;
    if (Array.isArray(data)) return data as Record<string, unknown>[];
  }
  return [];
}
