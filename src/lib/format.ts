function inteiroPt(valor: number) {
  const s = Math.round(valor).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function n(valor: number) {
  return inteiroPt(valor);
}

export function delta(valor: number) {
  if (valor === 0) return "igual";
  return valor > 0 ? `+${inteiroPt(valor)}` : inteiroPt(valor);
}

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

export function diaSemana(dia: string) {
  const [ano, mes, d] = dia.split("-").map(Number);
  return SEMANA[new Date(ano, mes - 1, d).getDay()] ?? "";
}

export function diaBr(dia: string) {
  const [ano, mes, d] = dia.split("-");
  if (!ano || !mes || !d) return dia;
  return `${diaSemana(dia)} ${d}/${mes}`;
}

export function quandoBr(quando: string | null) {
  if (!quando) return "nunca";
  const [data, hora] = quando.replace("T", " ").split(/[ ]/);
  const [ano, mes, d] = data.split("-");
  if (!ano || !mes || !d) return quando;
  const hm = hora?.slice(0, 5);
  return hm ? `${d}/${mes}/${ano} · ${hm}` : `${d}/${mes}/${ano}`;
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
