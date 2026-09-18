function inteiroPt(valor: number) {
  const s = Math.round(valor).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function n(valor: number) {
  return inteiroPt(valor);
}

export function nomeCurto(nome: string) {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return nome;
  if (partes[0].length <= 3 && partes[1]) return `${partes[0]} ${partes[1]}`;
  return partes[0];
}

export function brl(centavos: number) {
  const negativo = centavos < 0;
  const abs = Math.abs(Math.round(centavos));
  const reais = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  return `${negativo ? "-" : ""}R$ ${inteiroPt(reais)},${cents}`;
}
