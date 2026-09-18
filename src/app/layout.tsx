import type { Metadata } from "next";
import { Suspense } from "react";
import { Nav } from "@/components/Nav";
import { NavSessao } from "@/components/NavSessao";
import "./globals.css";

export const metadata: Metadata = {
  title: "MovingPay DataBridge",
  description: "Monitoria de arquivos EDI da MovingPay.",
};

const TEMA_BOOT = `try{var t=localStorage.getItem("databridge-tema");if(t==="claro"||t==="escuro")document.documentElement.dataset.tema=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" data-tema="escuro" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: TEMA_BOOT }} />
        <div className="shell">
          <Nav
            sessao={
              <Suspense fallback={<span className="navbar-entrar">SSO</span>}>
                <NavSessao />
              </Suspense>
            }
          />
          <div className="main">{children}</div>
        </div>
      </body>
    </html>
  );
}
