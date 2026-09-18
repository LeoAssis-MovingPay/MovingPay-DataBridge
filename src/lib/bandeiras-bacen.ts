/**
 * Arranjos de cartão do mapa CERC/BACEN (Registradora — Bandeira()).
 * PIX não entra: não é arranjo de cartão e fica de fora da conciliação EDI.
 */
const PREFIXOS = [
  "VISA",
  "MASTER",
  "MAESTRO",
  "ELO",
  "AMEX",
  "AMERICAN EXPRESS",
  "AMERICANEXPRESS",
  "HIPER",
  "CABAL",
  "DINERS",
  "JCB",
  "DISCOVER",
] as const;

export function ehBandeiraBacen(nome: string): boolean {
  const u = nome.trim().toUpperCase();
  if (!u || u === "PIX") return false;
  return PREFIXOS.some((p) => u === p || u.startsWith(p));
}

export function sqlBandeiraBacen(coluna = "t.card_brand"): string {
  const campo = `UPPER(TRIM(IFNULL(${coluna}, '')))`;
  return `(${PREFIXOS.map((p) => `${campo} = '${p}' OR ${campo} LIKE '${p}%'`).join(" OR ")})`;
}
