export async function register() {
  // Só no servidor Node em execução; no `next build` não há banco nem por que checar.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { iniciarMonitor } = await import("@/lib/saude");
  iniciarMonitor();
}
