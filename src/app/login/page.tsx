import { signIn } from "@/auth";
import { keycloakClientId, keycloakIssuer, keycloakPronto, roleObrigatoria } from "@/lib/keycloak";

export const metadata = {
  title: "Entrar — MovingPay DataBridge",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const erro = typeof params.error === "string" ? params.error : "";
  const pronto = keycloakPronto();
  const issuer = keycloakIssuer();
  const clientId = keycloakClientId();
  const role = roleObrigatoria();

  return (
    <main className="pagina login-pagina">
      <section className="painel login-card" aria-label="Entrar">
        <div className="painel-barra">
          <h1 className="painel-titulo">DataBridge</h1>
        </div>
        <div className="login-corpo">
          <p className="leitura">O mesmo SSO do Manager, realm prd-movingpay.</p>
          {erro ? <p className="nota">Não deu para entrar. Confira o client no Keycloak e tente de novo.</p> : null}
          {pronto ? (
            <form
              action={async () => {
                "use server";
                await signIn("keycloak", { redirectTo: "/" });
              }}
            >
              <button type="submit" className="login-btn">
                Entrar com MovingPay
              </button>
            </form>
          ) : (
            <div className="login-setup">
              <p>
                O app já aponta para <code>{issuer || "https://sso.movingpay.com.br/realms/prd-movingpay"}</code>. Falta o
                client <code>{clientId}</code> no Keycloak Admin.
              </p>
              <ol>
                <li>
                  Abra <code>https://sso.movingpay.com.br/admin/prd-movingpay/console/</code>
                </li>
                <li>
                  Clients → Create client → Client ID <code>{clientId}</code> → OpenID Connect
                </li>
                <li>Client authentication ON · Standard flow ON</li>
                <li>
                  Valid redirect URIs: <code>http://localhost:3000/api/auth/callback/keycloak</code>
                </li>
                <li>
                  Web origins: <code>http://localhost:3000</code>
                </li>
                <li>
                  Cole o secret em <code>KEYCLOAK_SECRET</code> no <code>.env.local</code> e reinicie o next
                </li>
                {role ? (
                  <li>
                    Quem entra precisa do grupo/role <code>{role}</code>, igual ao Manager
                  </li>
                ) : null}
              </ol>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
