/** Situações gravadas em `arquivos.situacao` pelo JobResumoArquivosEDI. */
const ROTULO: Record<string, string> = {
  file_empty: "Arquivo vazio",
  file_not_found: "Arquivo não encontrado",
  concluido: "Concluído",
  concluído: "Concluído",
  sucesso: "Concluído",
  pendente: "Pendente",
  na_fila: "Na fila",
  "falha no processamento": "Falha no processamento",
  "edi nao recebido": "EDI não recebido",
  "edi não recebido": "EDI não recebido",
};

export function ehArquivoVazio(situacao: string | null | undefined): boolean {
  return (situacao ?? "").trim().toLowerCase() === "file_empty";
}

/** `file_empty` fica de fora do monitor: chegou sem conteudo, nao e falha operacional. */
export const SQL_SEM_VAZIO = `LOWER(IFNULL(a.situacao, '')) <> 'file_empty'`;

export function arquivoComErro(processado: number | null | undefined, situacao: string | null | undefined): boolean {
  if (ehArquivoVazio(situacao)) return false;
  if (processado === 4) return true;
  const s = (situacao ?? "").trim().toLowerCase();
  if (!s) return false;
  return s === "file_not_found" || s.includes("erro") || s.includes("fail") || s.includes("falha");
}

/** Estado de um arquivo EDI. `vazio` é `file_empty`, que o monitor ignora. */
export type EstadoArquivo = "concluido" | "na_fila" | "pendente" | "erro" | "vazio";

function ehConcluido(processado: number | null | undefined, situacao: string): boolean {
  if (processado === 1) return true;
  return situacao === "concluido" || situacao === "concluído" || situacao === "sucesso";
}

/**
 * Chegar não é o mesmo que concluir: `processado` 0 é pendente e 2/3 é fila.
 * Espelha o CASE usado nas consultas para que SQL e TS não divirjam.
 */
export function classificarArquivo(
  processado: number | null | undefined,
  situacao: string | null | undefined,
): EstadoArquivo {
  if (ehArquivoVazio(situacao)) return "vazio";
  if (arquivoComErro(processado, situacao)) return "erro";
  const s = (situacao ?? "").trim().toLowerCase();
  if (ehConcluido(processado, s)) return "concluido";
  if (processado === 2 || processado === 3 || s === "na_fila") return "na_fila";
  return "pendente";
}

export function rotuloSituacao(valor: string | null | undefined): string {
  const bruto = valor?.trim() ?? "";
  if (!bruto) return "";
  const chave = bruto.toLowerCase();
  if (ROTULO[chave]) return ROTULO[chave];
  if (/^[a-z][a-z0-9_]*$/i.test(bruto)) return bruto.replace(/_/g, " ");
  return bruto;
}
