import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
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
          <Nav />
          <div className="main">{children}</div>
        </div>
      </body>
    </html>
  );
}
