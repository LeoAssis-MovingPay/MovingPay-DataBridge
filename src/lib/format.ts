function inteiroPt(valor: number) {
  const s = Math.round(valor).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function n(valor: number) {
  return inteiroPt(valor);
}

export function brl(centavos: number) {
  const negativo = centavos < 0;
  const abs = Math.abs(Math.round(centavos));
  const reais = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  return `${negativo ? "-" : ""}R$ ${inteiroPt(reais)},${cents}`;
}
