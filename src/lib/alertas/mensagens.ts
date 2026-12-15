/**
 * Formato das mensagens do Slack (Block Kit). Funções puras: o motor usa para enviar e a tela de Alertas usa
 * para a prévia, então o que aparece na prévia é exatamente o que sai no Slack.
 */
import type { Severidade } from "@/lib/alertas/config";

export type Bloco =
  | { type: "header"; text: { type: "plain_text"; text: string; emoji?: boolean } }
  | { type: "section"; text?: { type: "mrkdwn"; text: string }; fields?: { type: "mrkdwn"; text: string }[] }
  | { type: "context"; elements: { type: "mrkdwn"; text: string }[] }
  | { type: "divider" };

export type MensagemSlack = { texto: string; blocos?: Bloco[] };

export const EMOJI_SEV: Record<Severidade, string> = { critico: "🔴", alto: "🟠", medio: "🟡", info: "🔵" };
export const NOME_SEV: Record<Severidade, string> = { critico: "Crítico", alto: "Alto", medio: "Médio", info: "Info" };

export type DadosIncidente = {
  severidade: Severidade;
  titulo: string;
  detalhe: string;
  contexto?: string;
  abertoEm: string;
  nomeRegra: string;
};

export function duracao(min: number) {
  if (min < 60) return `${Math.max(0, Math.round(min))} min`;
  const h = Math.floor(min / 60);
  if (h >= 48) return `${Math.floor(h / 24)} d ${h % 24} h`;
  return `${h} h${min % 60 ? ` ${Math.round(min % 60)} min` : ""}`;
}

function horaSp(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
}

function diaSp(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
}

function curto(t: string, max: number) {
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Detalhe em lista quando vier separado por vírgula (ex.: vários subadquirentes). */
function detalheFormatado(detalhe: string) {
  const partes = detalhe.split(/,\s+(?![^()]*\))/).map((p) => p.trim()).filter(Boolean);
  if (partes.length >= 3) return partes.map((p) => `• ${p}`).join("\n");
  return detalhe;
}

/** Mensagem principal de um incidente. */
export function mensagemIncidente(i: DadosIncidente, urlPainel: string, mencoes = "", agora = Date.now()): MensagemSlack {
  const min = (agora - Date.parse(i.abertoEm)) / 60_000;
  const desde = `${diaSp(i.abertoEm) === diaSp(new Date(agora).toISOString()) ? "" : `${diaSp(i.abertoEm)} `}${horaSp(i.abertoEm)}${min >= 1 ? ` (há ${duracao(min)})` : ""}`;
  const blocos: Bloco[] = [
    { type: "header", text: { type: "plain_text", text: curto(`${EMOJI_SEV[i.severidade]}  ${i.titulo}`, 150), emoji: true } },
    { type: "divider" },
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: `*Severidade*\n${NOME_SEV[i.severidade]}` },
        { type: "mrkdwn", text: `*Desde*\n${desde}` },
        { type: "mrkdwn", text: `*Regra*\n${i.nomeRegra}` },
      ],
    },
    { type: "divider" },
    { type: "section", text: { type: "mrkdwn", text: `📋 *O que está acontecendo*\n\n${curto(detalheFormatado(i.detalhe), 2800)}` } },
  ];
  if (i.contexto) {
    blocos.push({ type: "divider" });
    blocos.push({ type: "section", text: { type: "mrkdwn", text: `🤖 *Provável causa (Grok)*\n\n_${curto(i.contexto, 900)}_` } });
  }
  blocos.push({ type: "divider" });
  blocos.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: `🔗 <${urlPainel}/alertas|Abrir no painel>   ·   reconheça ou silencie por lá${mencoes ? `   ·   ${mencoes}` : ""}` }],
  });
  return { texto: `${EMOJI_SEV[i.severidade]} ${NOME_SEV[i.severidade]}: ${i.titulo}`, blocos };
}

// ---------- respostas na thread (texto mrkdwn) ----------

const LINHA = "────────────────────";

export const thread = {
  atualizacao: (titulo: string, detalhe: string) => `🔄 *Atualização*\n${LINHA}\n*${titulo}*\n\n${detalheFormatado(detalhe)}`,
  continua: (min: number, detalhe: string) => `⏳ *Continua há ${duracao(min)}*\n${LINHA}\n${detalheFormatado(detalhe)}`,
  escalado: (min: number, mencoes: string) => `🚨 *Ninguém reconheceu em ${duracao(min)}*${mencoes ? `\n${LINHA}\n${mencoes}, podem olhar?` : ""}`,
  resolvido: (min: number) => `✅ *Resolvido* depois de ${duracao(min)}.`,
  grok: (texto: string) => `🤖 *Provável causa (Grok)*\n${LINHA}\n_${texto}_`,
  reconhecido: (quem: string) => `👀 *${quem}* está olhando.`,
  silenciado: (min: number, quem: string) => `🔕 Silenciado por ${duracao(min)} (${quem}).`,
};

export function mensagemTeste(quem: string, urlPainel: string): MensagemSlack {
  return {
    texto: "Teste do DataBridge Alertas",
    blocos: [
      { type: "section", text: { type: "mrkdwn", text: `🧪 *Teste do DataBridge Alertas*\nPedido por ${quem}. Se chegou aqui, o envio está funcionando. ✅` } },
      { type: "context", elements: [{ type: "mrkdwn", text: `🔗 <${urlPainel}/alertas|Abrir alertas>` }] },
    ],
  };
}

export type DadosResumo = {
  data: string;
  textoGrok: string | null;
  abertos: { severidade: Severidade; titulo: string; abertoEm: string }[];
  resolvidos: string[];
  erros: number;
  urlPainel: string;
};

export function mensagemResumo(r: DadosResumo, agora = Date.now()): MensagemSlack {
  const abertos = r.abertos.length
    ? r.abertos
        .slice(0, 8)
        .map((i) => `${EMOJI_SEV[i.severidade]} ${i.titulo} · há ${duracao((agora - Date.parse(i.abertoEm)) / 60_000)}`)
        .join("\n")
    : "Nenhum 🎉";
  const resolvidos = r.resolvidos.length ? r.resolvidos.slice(0, 6).map((t) => `• ${t}`).join("\n") : "Nenhum";
  const blocos: Bloco[] = [
    { type: "header", text: { type: "plain_text", text: `☀️  Resumo da manhã · ${r.data.split("-").reverse().slice(0, 2).join("/")}`, emoji: true } },
  ];
  blocos.push({ type: "divider" });
  if (r.textoGrok) blocos.push({ type: "section", text: { type: "mrkdwn", text: `🤖 ${r.textoGrok}` } }, { type: "divider" });
  blocos.push(
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: `*Abertos agora*\n${r.abertos.length}` },
        { type: "mrkdwn", text: `*Resolvidos em 24 h*\n${r.resolvidos.length}` },
        { type: "mrkdwn", text: `*Erros no log (24 h)*\n${r.erros}` },
      ],
    },
    { type: "divider" },
    { type: "section", text: { type: "mrkdwn", text: `📌 *Segue aberto*\n\n${abertos}` } },
    { type: "divider" },
    { type: "section", text: { type: "mrkdwn", text: `✅ *Resolvido desde ontem*\n\n${resolvidos}` } },
    { type: "divider" },
    {
      type: "context",
      elements: [{ type: "mrkdwn", text: `🔗 <${r.urlPainel}/alertas|Alertas>   ·   <${r.urlPainel}/monitoramento|Monitoramento>   ·   <${r.urlPainel}/arquivos|Arquivos EDI>` }],
    },
  );
  return { texto: `Resumo da manhã do DataBridge: ${r.abertos.length} aberto(s)`, blocos };
}
