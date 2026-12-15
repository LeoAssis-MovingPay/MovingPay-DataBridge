import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export type Severidade = "critico" | "alto" | "medio" | "info";
export type Destino = "grupo" | "grupo+plantao" | "resumo";

export type IdRegra =
  | "banco"
  | "sso"
  | "api"
  | "edi-faltando"
  | "geral"
  | "fila-travada"
  | "certificado"
  | "consultas-lentas"
  | "reprocessar"
  | "sincronizacao"
  | "erro-persistente"
  | "conciliacao"
  | "volume";

export type ConfigRegra = {
  ativa: boolean;
  /** Limite principal da regra (min, %, dias… conforme `unidade`). */
  limite: number;
  severidade: Severidade;
  destino: Destino;
  /** De quanto em quanto tempo repete o aviso enquanto continua (min). 0 = não repete. */
  repetirMin: number;
};

export type DefinicaoRegra = {
  id: IdRegra;
  nome: string;
  quando: string;
  unidade: string;
  /** Ainda não implementada no motor: aparece desligada na tela. */
  emBreve?: boolean;
};

export const REGRAS: DefinicaoRegra[] = [
  { id: "banco", nome: "Banco fora do ar", quando: "Réplica ou autenticação sem resposta por", unidade: "min" },
  { id: "sso", nome: "SSO / Keycloak fora", quando: "Login ou token falhando por", unidade: "min" },
  { id: "api", nome: "API Backoffice degradada", quando: "Sem mTLS ou com erro por", unidade: "min" },
  { id: "edi-faltando", nome: "EDI não chegou", quando: "Passou do horário esperado em", unidade: "min" },
  { id: "geral", nome: "Problema geral", quando: "Subadquirentes com erro ou atraso ao mesmo tempo", unidade: "%" },
  { id: "fila-travada", nome: "Fila travada", quando: "Arquivo processando ou na fila há mais de", unidade: "min" },
  { id: "certificado", nome: "Certificado mTLS", quando: "Avisar quando faltar (e de novo com 7 e 1 dia)", unidade: "dias" },
  { id: "consultas-lentas", nome: "Consultas lentas", quando: "Consultas acima de 5 s em 15 min, mais de", unidade: "consultas" },
  { id: "reprocessar", nome: "Reprocessamento falhou", quando: "Qualquer falha ao reprocessar", unidade: "—" },
  { id: "sincronizacao", nome: "Banco local parado", quando: "Cópia local sem sincronizar ou sem conexão por", unidade: "min" },
  { id: "erro-persistente", nome: "Erro persistente", quando: "Mesmo subadquirente falhando por", unidade: "dias", emBreve: true },
  { id: "conciliacao", nome: "Conciliação baixa", quando: "Subadquirente abaixo de", unidade: "%", emBreve: true },
  { id: "volume", nome: "Volume fora do normal", quando: "Arquivos do dia abaixo da média de 7 dias em", unidade: "%", emBreve: true },
];

export type ConfigAlertas = {
  regras: Record<IdRegra, ConfigRegra>;
  silencioDe: string;
  silencioAte: string;
  escalarMin: number;
  resumoManha: boolean;
  resumoHora: string;
  avisarResolvido: boolean;
  contextoGrok: boolean;
  /** Endereço do painel nas mensagens. */
  urlPainel: string;
};

export const PADRAO: ConfigAlertas = {
  regras: {
    banco: { ativa: true, limite: 5, severidade: "critico", destino: "grupo+plantao", repetirMin: 15 },
    sso: { ativa: true, limite: 5, severidade: "critico", destino: "grupo+plantao", repetirMin: 15 },
    api: { ativa: true, limite: 30, severidade: "alto", destino: "grupo", repetirMin: 60 },
    "edi-faltando": { ativa: true, limite: 120, severidade: "alto", destino: "grupo", repetirMin: 120 },
    geral: { ativa: true, limite: 30, severidade: "critico", destino: "grupo+plantao", repetirMin: 30 },
    "fila-travada": { ativa: true, limite: 45, severidade: "medio", destino: "grupo", repetirMin: 60 },
    certificado: { ativa: true, limite: 30, severidade: "alto", destino: "grupo", repetirMin: 1440 },
    "consultas-lentas": { ativa: true, limite: 10, severidade: "info", destino: "resumo", repetirMin: 0 },
    reprocessar: { ativa: false, limite: 1, severidade: "alto", destino: "grupo", repetirMin: 0 },
    sincronizacao: { ativa: true, limite: 20, severidade: "medio", destino: "grupo", repetirMin: 120 },
    "erro-persistente": { ativa: false, limite: 3, severidade: "medio", destino: "grupo", repetirMin: 1440 },
    conciliacao: { ativa: false, limite: 80, severidade: "medio", destino: "resumo", repetirMin: 0 },
    volume: { ativa: false, limite: 50, severidade: "medio", destino: "grupo", repetirMin: 1440 },
  },
  silencioDe: "22:00",
  silencioAte: "07:00",
  escalarMin: 30,
  resumoManha: true,
  resumoHora: "08:00",
  avisarResolvido: true,
  contextoGrok: true,
  urlPainel: process.env.AUTH_URL || "https://databridge.movingpay.corp",
};

/** Pasta de dados do app (config e incidentes). No Docker vira volume: ./dados → /app/dados. */
export function pastaDados(): string {
  return resolve(process.env.DATABRIDGE_DADOS || join(process.cwd(), "dados"));
}

export function escreverJson(arquivo: string, dados: unknown) {
  mkdirSync(dirname(arquivo), { recursive: true });
  const tmp = `${arquivo}.tmp`;
  writeFileSync(tmp, JSON.stringify(dados, null, 2));
  renameSync(tmp, arquivo);
}

export function lerJson<T>(arquivo: string): T | null {
  try {
    return JSON.parse(readFileSync(arquivo, "utf8")) as T;
  } catch {
    return null;
  }
}

const ARQUIVO = () => join(pastaDados(), "alertas-config.json");

function hora(v: unknown, padrao: string) {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : padrao;
}

function numero(v: unknown, padrao: number, min = 0, max = 100_000) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
}

/** Junta o que veio (arquivo ou tela) com o padrão, validando cada campo. */
export function normalizar(bruto: unknown): ConfigAlertas {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Omit<Partial<ConfigAlertas>, "regras"> & { regras?: Record<string, Partial<ConfigRegra>> };
  const regras = {} as Record<IdRegra, ConfigRegra>;
  for (const def of REGRAS) {
    const p = PADRAO.regras[def.id];
    const r: Partial<ConfigRegra> = b.regras?.[def.id] ?? {};
    regras[def.id] = {
      ativa: def.emBreve ? false : typeof r.ativa === "boolean" ? r.ativa : p.ativa,
      limite: numero(r.limite, p.limite, 0),
      severidade: ["critico", "alto", "medio", "info"].includes(String(r.severidade)) ? (r.severidade as Severidade) : p.severidade,
      destino: ["grupo", "grupo+plantao", "resumo"].includes(String(r.destino)) ? (r.destino as Destino) : p.destino,
      repetirMin: numero(r.repetirMin, p.repetirMin, 0, 10_080),
    };
  }
  return {
    regras,
    silencioDe: hora(b.silencioDe, PADRAO.silencioDe),
    silencioAte: hora(b.silencioAte, PADRAO.silencioAte),
    escalarMin: numero(b.escalarMin, PADRAO.escalarMin, 0, 1440),
    resumoManha: typeof b.resumoManha === "boolean" ? b.resumoManha : PADRAO.resumoManha,
    resumoHora: hora(b.resumoHora, PADRAO.resumoHora),
    avisarResolvido: typeof b.avisarResolvido === "boolean" ? b.avisarResolvido : PADRAO.avisarResolvido,
    contextoGrok: typeof b.contextoGrok === "boolean" ? b.contextoGrok : PADRAO.contextoGrok,
    urlPainel: typeof b.urlPainel === "string" && /^https?:\/\//.test(b.urlPainel) ? b.urlPainel.replace(/\/$/, "") : PADRAO.urlPainel,
  };
}

export function lerConfig(): ConfigAlertas {
  return normalizar(lerJson(ARQUIVO()));
}

export function salvarConfig(bruto: unknown): ConfigAlertas {
  const cfg = normalizar(bruto);
  escreverJson(ARQUIVO(), cfg);
  return cfg;
}
