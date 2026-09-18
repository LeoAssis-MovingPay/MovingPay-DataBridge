import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "MovingPay DataBridge",
  description: "Monitoria de arquivos EDI da MovingPay.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>
        <div className="shell">
          <Nav />
          <div className="main">{children}</div>
        </div>
      </body>
    </html>
  );
}
