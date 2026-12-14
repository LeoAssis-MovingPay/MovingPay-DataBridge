import NextAuth from "next-auth";
import Keycloak from "next-auth/providers/keycloak";
import { gruposDoPerfil, keycloakClientId, keycloakIssuer, keycloakPronto, keycloakSecret, roleObrigatoria } from "@/lib/keycloak";

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  providers: keycloakPronto()
    ? [
        Keycloak({
          clientId: keycloakClientId(),
          clientSecret: keycloakSecret(),
          issuer: keycloakIssuer(),
        }),
      ]
    : [],
  pages: { signIn: "/login" },
  callbacks: {
    authorized({ auth: sessao, request }) {
      const path = request.nextUrl.pathname;
      if (path.startsWith("/api/auth") || path === "/login" || path === "/api/health" || path === "/api/alertas/avaliar" || path.startsWith("/api/v1/")) return true;
      if (!keycloakPronto()) return true;
      if (!sessao?.user) return false;
      const role = roleObrigatoria();
      if (role && !(sessao.groups ?? []).includes(role)) return false;
      return true;
    },
    jwt({ token, profile }) {
      if (profile) token.groups = gruposDoPerfil(profile);
      return token;
    },
    session({ session, token }) {
      session.groups = Array.isArray(token.groups) ? token.groups.map(String) : [];
      return session;
    },
  },
});
