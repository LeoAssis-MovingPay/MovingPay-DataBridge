/** Mesmos nomes do Manager em `Manager/07-Operacional/Configuração.md`. */
export function keycloakIssuer() {
  return process.env.KEYCLOAK_ISSUER || process.env.AUTH_KEYCLOAK_ISSUER || "";
}

export function keycloakClientId() {
  return process.env.KEYCLOAK_ID || process.env.AUTH_KEYCLOAK_ID || "databridge-movingpay";
}

export function keycloakSecret() {
  return process.env.KEYCLOAK_SECRET || process.env.AUTH_KEYCLOAK_SECRET || "";
}

export function keycloakPronto() {
  return Boolean(keycloakIssuer() && keycloakClientId() && keycloakSecret());
}

export function roleObrigatoria() {
  return process.env.KC_REQUIRED_ROLE || "";
}

export function gruposDoPerfil(profile: unknown): string[] {
  if (!profile || typeof profile !== "object") return [];
  const p = profile as { groups?: unknown; realm_access?: { roles?: unknown } };
  if (Array.isArray(p.groups)) return p.groups.map(String);
  if (Array.isArray(p.realm_access?.roles)) return p.realm_access.roles.map(String);
  return [];
}
