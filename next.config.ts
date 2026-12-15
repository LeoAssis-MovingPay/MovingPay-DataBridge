import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // mysql2 usa require dinamico e nao deve ser empacotado pelo bundler do servidor.
  serverExternalPackages: ["mysql2", "pg"],
  // Sem isso o Turbopack sobe a arvore procurando lockfile e acha um fora do repo.
  turbopack: { root: __dirname },
};

export default nextConfig;
