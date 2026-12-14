import { registrar } from "@/lib/registro";
import { fetchComMtls } from "@/lib/mtls-fetch";

export type TokenClaims = {
  aud?: string | string[];
  azp?: string;
  typ?: string;
  customerId?: string | number;
  customerDocumentNumber?: string;
};

type TokenCache = {
  accessToken: string;
  claims: TokenClaims;
  expiresAt: number;
};

let cache: TokenCache | null = null;

function env(key: string): string {
  let value = process.env[key] ?? "";
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return value;
}

function tokenUrl(): string {
  return (
    process.env.EDI_API_TOKEN_URL ??
    "https://sso.movingpay.com.br/realms/prd-movingpay/protocol/openid-connect/token"
  );
}

export function decodificarClaims(jwt: string): TokenClaims {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
    return {
      aud: payload.aud as string | string[] | undefined,
      azp: typeof payload.azp === "string" ? payload.azp : undefined,
      typ: typeof payload.typ === "string" ? payload.typ : undefined,
      customerId: (payload.customerId ?? payload.customers_id) as string | number | undefined,
      customerDocumentNumber:
        typeof payload.customerDocumentNumber === "string" ? payload.customerDocumentNumber : undefined,
    };
  } catch {
    return {};
  }
}

export function claimsParaDiagnostico(claims: TokenClaims): string {
  const aud = Array.isArray(claims.aud) ? claims.aud.join(",") : (claims.aud ?? "");
  return `aud=${aud || "?"} azp=${claims.azp ?? "?"} customerId=${claims.customerId ?? "?"} cnpj=${claims.customerDocumentNumber ?? "?"}`;
}

export function tokenEhMtls(claims: TokenClaims): boolean {
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud].filter(Boolean);
  return aud.includes("api-subacquirer-mtls") || claims.azp === "api-subacquirer-mtls";
}

export async function getBackofficeSessao(): Promise<{ token: string; claims: TokenClaims }> {
  const agora = Date.now();
  if (cache && cache.expiresAt > agora + 15_000) {
    return { token: cache.accessToken, claims: cache.claims };
  }

  const clientId = env("EDI_MTLS_CLIENT_ID");
  const clientSecret = env("EDI_MTLS_CLIENT_SECRET");
  if (!clientId || !clientSecret) {
    throw new Error("Preencha EDI_MTLS_CLIENT_ID e EDI_MTLS_CLIENT_SECRET no .env.local.");
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
    audience: env("EDI_API_TOKEN_AUDIENCE") || "api-subacquirer-mtls",
  });
  const scope = env("EDI_API_TOKEN_SCOPE");
  if (scope) body.set("scope", scope);

  const payload = body.toString();
  const init = {
    method: "POST" as const,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: payload,
  };

  // Keycloak nao exige o cert do api-backoffice; mTLS so na API.
  let status: number;
  let text: string;
  try {
    const resposta = await fetch(tokenUrl(), { ...init, cache: "no-store" });
    status = resposta.status;
    text = await resposta.text();
  } catch {
    const resposta = await fetchComMtls(tokenUrl(), init);
    status = resposta.status;
    text = resposta.text;
  }

  if (status < 200 || status >= 300) {
    registrar("erro", "keycloak", `Token client_credentials recusado (${status}): ${text.slice(0, 160)}`);
    throw new Error(`Token Keycloak ${status}: ${text.slice(0, 220)}`);
  }

  let json: { access_token?: string; expires_in?: number };
  try {
    json = JSON.parse(text) as { access_token?: string; expires_in?: number };
  } catch {
    throw new Error("O Keycloak nao devolveu JSON no token.");
  }

  if (!json.access_token) {
    throw new Error("O Keycloak nao devolveu access_token.");
  }

  const claims = decodificarClaims(json.access_token);
  registrar("info", "keycloak", `Token client_credentials renovado (expira em ${Math.round(Number(json.expires_in ?? 60) / 60)} min)`);
  cache = {
    accessToken: json.access_token,
    claims,
    expiresAt: agora + Math.max(30, Number(json.expires_in ?? 60) - 20) * 1000,
  };
  return { token: cache.accessToken, claims };
}

export async function getBackofficeToken(): Promise<string> {
  const sessao = await getBackofficeSessao();
  return sessao.token;
}

/** Quando o token em cache expira (ms epoch), para a tela de monitoramento. */
export function tokenExpiraEm(): number | null {
  return cache?.expiresAt ?? null;
}
