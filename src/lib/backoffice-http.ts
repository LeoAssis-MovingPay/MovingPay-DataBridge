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

export async function getBackofficeJson<T>(path: string, query: URLSearchParams): Promise<T> {
  let sessao: Awaited<ReturnType<typeof getBackofficeSessao>>;
  try {
    sessao = await getBackofficeSessao();
  } catch (erro) {
    throw new BackofficeHttpError(erro instanceof Error ? erro.message : String(erro));
  }

  if (!mtlsPronto()) {
    throw new BackofficeHttpError(
      "O gateway api-backoffice exige mTLS. Cole certs/client.pem e reinicie o next.",
      401,
    );
  }

  const customer = customerId(sessao.claims.customerId);
  const url = `${baseUrl()}${path}?${query.toString()}`;
  const headers: Record<string, string> = {
    Authorization: sessao.token.startsWith("Bearer ") ? sessao.token : `Bearer ${sessao.token}`,
    Accept: "application/json",
    "Cache-Control": "no-cache",
  };
  if (customer) headers.Customer = customer;

  const resposta = await fetchComMtls(url, { headers });
  if (resposta.status < 200 || resposta.status >= 300) {
    if (resposta.status === 401) {
      const ip = await ipSaida();
      const audOk = tokenEhMtls(sessao.claims)
        ? "JWT com audience mTLS"
        : "JWT sem audience api-subacquirer-mtls";
      throw new BackofficeHttpError(
        [
          `API 401 em ${path}. Liberar IP ${ip} no certificado.`,
          audOk,
          claimsParaDiagnostico(sessao.claims),
          resposta.text.slice(0, 160),
        ].join(" "),
        401,
      );
    }
    throw new BackofficeHttpError(`API ${resposta.status} em ${path}: ${resposta.text.slice(0, 240)}`, resposta.status);
  }

  try {
    return JSON.parse(resposta.text) as T;
  } catch {
    throw new BackofficeHttpError(`A API ${path} nao devolveu JSON valido.`);
  }
}

export function linhasAdonis(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) return json as Record<string, unknown>[];
  if (json && typeof json === "object" && "data" in json) {
    const data = (json as { data?: unknown }).data;
    if (Array.isArray(data)) return data as Record<string, unknown>[];
  }
  return [];
}
