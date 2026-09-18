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

export function rotuloSituacao(valor: string | null | undefined): string {
  const bruto = valor?.trim() ?? "";
  if (!bruto) return "";
  const chave = bruto.toLowerCase();
  if (ROTULO[chave]) return ROTULO[chave];
  if (/^[a-z][a-z0-9_]*$/i.test(bruto)) return bruto.replace(/_/g, " ");
  return bruto;
}
