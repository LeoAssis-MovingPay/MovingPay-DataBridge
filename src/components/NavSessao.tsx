import { auth, signOut } from "@/auth";
import Link from "next/link";
import { keycloakPronto } from "@/lib/keycloak";

export async function NavSessao() {
  const session = await auth();
  const user = session?.user;

  if (user?.email) {
    return (
      <form
        className="navbar-sessao"
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/login" });
        }}
      >
        <span className="navbar-user" title={user.email}>
          {user.email}
        </span>
        <button type="submit">Sair</button>
      </form>
    );
  }

  return (
    <Link href="/login" className="navbar-entrar">
      {keycloakPronto() ? "Entrar" : "SSO"}
    </Link>
  );
}
