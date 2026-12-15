import { X509Certificate } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { getBackofficeSessao, tokenExpiraEm } from "@/lib/backoffice-token";
import { contagemConsultas, infoBanco, pingBanco, type PoolKind } from "@/lib/db";
import { keycloakIssuer } from "@/lib/keycloak";
import { localConfigurado } from "@/lib/local/pg";
import { statusLocal } from "@/lib/local/sync";
import { fetchComMtls, mtlsCertPath, mtlsPronto } from "@/lib/mtls-fetch";
import { amostrar, amostras, eventos, mensagemDeErro, registrar, type EventoLog } from "@/lib/registro";

export type StatusServico = "ok" | "degradado" | "falha" | "desligado";
export type Tom = "ok" | "aviso" | "erro" | "neutro";

export type LinhaServico = { rotulo: string; valor: string; tom?: Tom };

export type Servico = {
  id: "replica" | "auth" | "keycloak" | "api" | "local";
  nome: string;
  alvo: string;
  status: StatusServico;
  destaque: string;
  legenda: string;
  linhas: LinhaServico[];
  amostras: (number | null)[];
};

export type Certificado = {
  presente: boolean;
  arquivo: string;
  cn: string | null;
  validoAte: string | null;
  diasRestantes: number | null;
  status: StatusServico;
  erro?: string;
};

export type InfoApp = {
  versao: string;
  noArDesde: string;
  memoriaMb: number;
  node: string;
};

export type Saude = {
  verificadoEm: string;
  servicos: Servico[];
  certificado: Certificado;
  app: InfoApp;
  saudaveis: number;
  alerta: string | null;
  eventos: EventoLog[];
};

const CACHE_MS = 30_000;
const INTERVALO_MS = 60_000;
const DIA_MS = 86_400_000;

type Global = {
  __databridgeSaude?: { em: number; promessa: Promise<Saude> };
  __databridgeStatus?: Record<string, StatusServico>;
  __databridgeMonitor?: ReturnType<typeof setInterval>;
};
const g = globalThis as unknown as Global;
const ultimoStatus = (g.__databridgeStatus ??= {});

function comTimeout<T>(p: Promise<T>, ms: number, oque: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${oque}: sem resposta em ${Math.round(ms / 1000)} s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

function ms(valor: number): string {
  return valor >= 1000 ? `${(valor / 1000).toFixed(1).replace(".", ",")} s` : `${Math.round(valor)} ms`;
}

function falhas24h(origem: string): LinhaServico {
  const desde = Date.now() - DIA_MS;
  const lista = eventos(500).filter((e) => e.origem === origem && e.nivel === "erro" && Date.parse(e.em) >= desde);
  if (!lista.length) return { rotulo: "Falhas 24 h", valor: "nenhuma", tom: "ok" };
  const hora = new Date(lista[0].em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  return { rotulo: "Falhas 24 h", valor: `${lista.length} · última às ${hora}`, tom: "erro" };
}

function serie(id: string): (number | null)[] {
  return amostras(id).map((a) => a.ms);
}

async function verificarBanco(kind: PoolKind): Promise<Servico> {
  const info = infoBanco(kind);
  const id = kind === "customer" ? "replica" : "auth";
  const origem = kind === "customer" ? "banco · réplica" : "banco · auth";
  const base = {
    id,
    nome: kind === "customer" ? `Banco réplica · ${info.database || "ebdb"}` : `Banco autenticação · ${info.database || "clientes"}`,
    alvo: info.host ? `${info.host}:${info.porta}${info.alvo ? ` → ${info.alvo}` : ""}` : "não configurado",
  } as const;

  if (!info.configurado) {
    return { ...base, status: "desligado", destaque: "—", legenda: "variáveis do banco vazias", linhas: [], amostras: [] };
  }

  try {
    const tempo = await comTimeout(pingBanco(kind), 20_000, "SELECT 1");
    amostrar(id, tempo);
    const depois = infoBanco(kind);
    const q = contagemConsultas(kind);
    return {
      ...base,
      status: tempo > 3000 ? "degradado" : "ok",
      destaque: ms(tempo),
      legenda: "SELECT 1 agora",
      linhas: [
        { rotulo: "Pool", valor: depois.emUso != null ? `${depois.emUso} de ${depois.limite} em uso` : `até ${depois.limite}` },
        {
          rotulo: "Consultas (15 min)",
          valor: `${q.total}${q.lentas ? ` · ${q.lentas} lenta${q.lentas > 1 ? "s" : ""}` : ""}${q.segundos ? ` · ${q.segundos} s no banco` : ""}`,
          tom: q.lentas > 5 ? "aviso" : undefined,
        },
        falhas24h(origem),
      ],
      amostras: serie(id),
    };
  } catch (erro) {
    amostrar(id, null);
    return {
      ...base,
      status: "falha",
      destaque: "Sem conexão",
      legenda: mensagemDeErro(erro).slice(0, 140),
      linhas: [falhas24h(origem)],
      amostras: serie(id),
    };
  }
}

async function verificarKeycloak(): Promise<Servico> {
  const issuer = keycloakIssuer();
  const base = { id: "keycloak", nome: "Keycloak · SSO", alvo: issuer.replace(/^https?:\/\//, "") || "não configurado" } as const;
  if (!issuer) {
    return { ...base, status: "desligado", destaque: "—", legenda: "KEYCLOAK_ISSUER vazio", linhas: [], amostras: [] };
  }

  const linhas: LinhaServico[] = [];
  let status: StatusServico = "ok";
  let destaque = "—";
  let legenda = "login dos usuários";

  const inicio = performance.now();
  try {
    const r = await fetch(`${issuer}/.well-known/openid-configuration`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const tempo = performance.now() - inicio;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    amostrar("keycloak", tempo);
    destaque = ms(tempo);
    linhas.push({ rotulo: "Login dos usuários", valor: "ok", tom: "ok" });
  } catch (erro) {
    amostrar("keycloak", null);
    status = "falha";
    destaque = "Sem resposta";
    legenda = mensagemDeErro(erro).slice(0, 140);
    linhas.push({ rotulo: "Login dos usuários", valor: "indisponível", tom: "erro" });
  }

  if (process.env.EDI_MTLS_CLIENT_ID) {
    try {
      await comTimeout(getBackofficeSessao(), 10_000, "token");
      const expira = tokenExpiraEm();
      const min = expira ? Math.max(0, Math.round((expira - Date.now()) / 60_000)) : null;
      linhas.push({ rotulo: "Token da API", valor: min != null ? `válido · renova em ${min} min` : "válido", tom: "ok" });
    } catch (erro) {
      if (status === "ok") status = "degradado";
      linhas.push({ rotulo: "Token da API", valor: mensagemDeErro(erro).slice(0, 80), tom: "erro" });
    }
  }
  linhas.push(falhas24h("keycloak"));
  return { ...base, status, destaque, legenda, linhas, amostras: serie("keycloak") };
}

function verificarCertificado(): Certificado {
  const arquivo = mtlsCertPath();
  const curto = arquivo.replace(process.cwd(), "").replace(/^[\\/]/, "");
  if (!existsSync(arquivo)) {
    return { presente: false, arquivo: curto, cn: null, validoAte: null, diasRestantes: null, status: "falha", erro: "arquivo não encontrado" };
  }
  try {
    const cert = new X509Certificate(readFileSync(arquivo));
    const ate = new Date(cert.validTo);
    const dias = Math.floor((ate.getTime() - Date.now()) / DIA_MS);
    const cn = /CN=([^\n,]+)/.exec(cert.subject)?.[1] ?? null;
    return {
      presente: true,
      arquivo: curto,
      cn,
      validoAte: ate.toISOString(),
      diasRestantes: dias,
      status: dias < 0 ? "falha" : dias <= 30 ? "degradado" : "ok",
    };
  } catch (erro) {
    return { presente: true, arquivo: curto, cn: null, validoAte: null, diasRestantes: null, status: "falha", erro: mensagemDeErro(erro) };
  }
}

async function verificarApi(cert: Certificado): Promise<Servico> {
  const baseUrl = (process.env.EDI_API_BASE_URL ?? "https://api-backoffice.movingpay.com.br").replace(/\/$/, "");
  const base = { id: "api", nome: "API Backoffice (mTLS)", alvo: baseUrl.replace(/^https?:\/\//, "") } as const;
  const viaBanco: LinhaServico = { rotulo: "Arquivos EDI", valor: "usando clientes.arquivos", tom: "aviso" };
  const semReprocessar: LinhaServico = { rotulo: "Reprocessar", valor: "indisponível", tom: "erro" };

  if (!mtlsPronto() || cert.status === "falha") {
    amostrar("api", null);
    return {
      ...base,
      status: "degradado",
      destaque: !mtlsPronto() ? "Sem certificado" : "Certificado vencido",
      legenda: !mtlsPronto() ? "certs/client.pem ou client.key ausente" : `venceu em ${cert.validoAte?.slice(0, 10) ?? "?"}`,
      linhas: [viaBanco, semReprocessar, falhas24h("api-backoffice")],
      amostras: serie("api"),
    };
  }

  const inicio = performance.now();
  try {
    const sessao = await comTimeout(getBackofficeSessao(), 10_000, "token");
    const customer = process.env.EDI_API_CUSTOMER?.trim() || (sessao.claims.customerId != null ? String(sessao.claims.customerId) : "");
    const headers: Record<string, string> = {
      Authorization: sessao.token.startsWith("Bearer ") ? sessao.token : `Bearer ${sessao.token}`,
      Accept: "application/json",
    };
    if (customer) headers.Customer = customer;
    const r = await comTimeout(fetchComMtls(`${baseUrl}/api/v3/arquivos?limit=1`, { headers }), 15_000, "GET /api/v3/arquivos");
    const tempo = performance.now() - inicio;
    const ok = r.status >= 200 && r.status < 300;
    amostrar("api", ok ? tempo : null);
    return {
      ...base,
      status: ok ? "ok" : r.status === 401 || r.status === 403 ? "degradado" : "falha",
      destaque: ok ? ms(tempo) : `HTTP ${r.status}`,
      legenda: ok ? "GET /api/v3/arquivos agora" : r.text.slice(0, 140),
      linhas: ok
        ? [
            { rotulo: "Arquivos EDI", valor: "via API", tom: "ok" },
            { rotulo: "Reprocessar", valor: "disponível", tom: "ok" },
            falhas24h("api-backoffice"),
          ]
        : [viaBanco, semReprocessar, falhas24h("api-backoffice")],
      amostras: serie("api"),
    };
  } catch (erro) {
    amostrar("api", null);
    const msg = mensagemDeErro(erro);
    const timeout = /ETIMEDOUT|sem resposta|ECONNRESET/i.test(msg);
    return {
      ...base,
      status: "falha",
      destaque: timeout ? "Sem resposta" : "Falha",
      legenda: timeout ? "IP do servidor pode não estar liberado na allowlist" : msg.slice(0, 140),
      linhas: [viaBanco, semReprocessar, falhas24h("api-backoffice")],
      amostras: serie("api"),
    };
  }
}

const NOME_STATUS: Record<StatusServico, string> = { ok: "saudável", degradado: "degradado", falha: "em falha", desligado: "desligado" };

function registrarMudancas(servicos: Servico[], cert: Certificado) {
  for (const s of servicos) {
    const antes = ultimoStatus[s.id];
    if (antes === s.status) continue;
    ultimoStatus[s.id] = s.status;
    if (antes == null && s.status === "ok") continue;
    const nivel = s.status === "ok" ? "ok" : s.status === "falha" ? "erro" : "aviso";
    registrar(nivel, s.id === "api" ? "api-backoffice" : s.id === "replica" ? "banco · réplica" : s.id === "auth" ? "banco · auth" : s.id === "local" ? "banco local" : "keycloak",
      `${s.nome} ${antes ? `${NOME_STATUS[antes]} → ` : ""}${NOME_STATUS[s.status]}: ${s.destaque}${s.status !== "ok" ? ` (${s.legenda})` : ""}`);
  }
  if (ultimoStatus.cert !== cert.status) {
    ultimoStatus.cert = cert.status;
    if (cert.status !== "ok") {
      registrar(cert.status === "falha" ? "erro" : "aviso", "certificado",
        !cert.presente ? "Certificado mTLS ausente" : cert.diasRestantes != null && cert.diasRestantes < 0 ? "Certificado mTLS vencido" : `Certificado mTLS vence em ${cert.diasRestantes} dias`);
    }
  }
}

const NOME_FONTE: Record<string, string> = {
  arquivos: "Arquivos (3 dias)",
  "arquivos-inicial": "Carga inicial",
  vendas: "Vendas",
  "vendas-completa": "Vendas (31 dias)",
  cadastro: "Cadastro",
};

function horaSp(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
}

/** Banco local (cópia do réplica, sincronizada a cada 5 min). Só aparece quando DATABRIDGE_PG_URL existe. */
async function verificarLocal(): Promise<Servico | null> {
  if (!localConfigurado()) return null;
  const inicio = performance.now();
  const st = await comTimeout(statusLocal(), 8000, "Banco local");
  const tempo = performance.now() - inicio;
  const conexao = st.ultimas.find((u) => u.fonte === "conexão");
  amostrar("local", conexao ? null : tempo);
  const base = { id: "local" as const, nome: "Banco local · databridge", alvo: "Postgres (monitor-postgres)", amostras: serie("local") };
  if (conexao) {
    return { ...base, status: "falha", destaque: "Sem conexão", legenda: (conexao.erro ?? "").slice(0, 140), linhas: [falhas24h("banco local")] };
  }
  const idadeMin = st.dadosDe ? (Date.now() - Date.parse(st.dadosDe)) / 60_000 : Infinity;
  const ultimoErro = st.ultimas.find((u) => !u.ok);
  const linhas: LinhaServico[] = st.ultimas
    .filter((u) => NOME_FONTE[u.fonte])
    .map((u) => ({
      rotulo: NOME_FONTE[u.fonte],
      valor: u.ok ? `${horaSp(u.em)} · ${u.linhas} linhas${u.duracaoMs != null ? ` · ${ms(u.duracaoMs)}` : ""}` : `falhou às ${horaSp(u.em)}`,
      tom: u.ok ? undefined : "erro",
    }));
  linhas.push({ rotulo: "Tamanho", valor: `${st.tamanhoMb ?? "?"} MB · ${st.arquivos ?? "?"} arquivos` });
  linhas.push(falhas24h("banco local"));

  if (!st.pronto) {
    return {
      ...base,
      status: "degradado",
      destaque: st.rodando && !st.dadosDe ? "Carga inicial" : "Atrasado",
      legenda: st.rodando && !st.dadosDe ? "Copiando 100 dias de arquivos; as telas leem do réplica até terminar" : ultimoErro?.erro?.slice(0, 140) ?? "As telas estão lendo do réplica",
      linhas,
    };
  }
  return {
    ...base,
    status: idadeMin > 12 ? "degradado" : "ok",
    destaque: `dados de ${horaSp(st.dadosDe)}`,
    legenda: idadeMin > 12 ? `última sincronização há ${Math.round(idadeMin)} min` : "telas EDI e Vendas leem daqui",
    linhas,
  };
}

async function coletar(): Promise<Saude> {
  const cert = verificarCertificado();
  const [replica, auth, keycloak, api, local] = await Promise.all([
    verificarBanco("customer"),
    verificarBanco("auth"),
    verificarKeycloak(),
    verificarApi(cert),
    verificarLocal().catch((e): Servico => ({
      id: "local",
      nome: "Banco local · databridge",
      alvo: "Postgres (monitor-postgres)",
      status: "falha",
      destaque: "Sem resposta",
      legenda: mensagemDeErro(e).slice(0, 140),
      linhas: [],
      amostras: serie("local"),
    })),
  ]);
  const servicos = [replica, auth, keycloak, api, ...(local ? [local] : [])];
  registrarMudancas(servicos, cert);

  const ativos = servicos.filter((s) => s.status !== "desligado");
  const saudaveis = ativos.filter((s) => s.status === "ok").length;
  const pior = servicos.find((s) => s.status === "falha") ?? servicos.find((s) => s.status === "degradado");
  const alerta = pior
    ? pior.id === "api"
      ? `${pior.nome}: ${pior.destaque.toLowerCase()}. Os arquivos vêm do banco e o reprocessamento fica desligado.`
      : `${pior.nome}: ${pior.destaque.toLowerCase()}. ${pior.legenda}`
    : cert.status === "degradado"
      ? `Certificado mTLS vence em ${cert.diasRestantes} dias: hora de pedir a renovação ao suporte.`
      : null;

  const iniciado = new Date(Date.now() - process.uptime() * 1000);
  return {
    verificadoEm: new Date().toISOString(),
    servicos,
    certificado: cert,
    app: {
      versao: process.env.APP_VERSION || "dev",
      noArDesde: iniciado.toISOString(),
      memoriaMb: Math.round(process.memoryUsage().rss / 1_048_576),
      node: process.version,
    },
    saudaveis,
    alerta,
    eventos: eventos(200),
  };
}

/** Resultado com cache curto: várias abas abertas não multiplicam as consultas. */
export function verificarSaude(opts: { forcar?: boolean } = {}): Promise<Saude> {
  const atual = g.__databridgeSaude;
  if (!opts.forcar && atual && Date.now() - atual.em < CACHE_MS) return atual.promessa;
  const promessa = coletar();
  g.__databridgeSaude = { em: Date.now(), promessa };
  promessa.catch(() => {
    if (g.__databridgeSaude?.promessa === promessa) g.__databridgeSaude = undefined;
  });
  return promessa;
}

/** Checagem de fundo, para o histórico e o log existirem mesmo sem ninguém na tela. */
export function iniciarMonitor(): void {
  if (g.__databridgeMonitor) return;
  registrar("info", "app", `DataBridge iniciado (versão ${process.env.APP_VERSION || "dev"})`);
  const rodar = async () => {
    try {
      await verificarSaude();
    } catch (erro) {
      registrar("erro", "app", `Checagem de saúde falhou: ${mensagemDeErro(erro)}`);
    }
    // Os alertas rodam numa rota (contexto de requisição), porque as consultas de EDI exigem isso no Next.
    try {
      const r = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/alertas/avaliar`, {
        method: "POST",
        headers: { "x-databridge-interno": process.env.AUTH_SECRET ?? "" },
        signal: AbortSignal.timeout(120_000),
      });
      if (!r.ok) registrar("aviso", "alertas", `Avaliação devolveu HTTP ${r.status}`);
    } catch (erro) {
      registrar("aviso", "alertas", `Não consegui chamar a avaliação de alertas: ${mensagemDeErro(erro)}`);
    }
  };
  setTimeout(() => void rodar(), 5_000).unref?.();
  g.__databridgeMonitor = setInterval(() => void rodar(), INTERVALO_MS);
  g.__databridgeMonitor.unref?.();
}
