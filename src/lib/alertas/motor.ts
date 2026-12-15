import { join } from "node:path";
import { montarDashboardEdi } from "@/lib/dashboard-edi";
import { lerPeriodo } from "@/lib/periodo";
import { eventos, mensagemDeErro, registrar } from "@/lib/registro";
import { verificarSaude, type Saude } from "@/lib/saude";
import { escreverJson, lerConfig, lerJson, pastaDados, REGRAS, type ConfigAlertas, type IdRegra, type Severidade } from "@/lib/alertas/config";
import { modoApi, perguntarGrok, registrarContatoGrok, registrarRespostaGrok, tokenGrok } from "@/lib/alertas/grok";
import { mensagemIncidente, mensagemResumo, mensagemTeste, thread as textoThread } from "@/lib/alertas/mensagens";
import { enviarSlack, mencoesPlantao, statusSlack } from "@/lib/alertas/slack";

export type Incidente = {
  chave: string;
  regra: IdRegra;
  severidade: Severidade;
  titulo: string;
  detalhe: string;
  contexto?: string;
  abertoEm: string;
  atualizadoEm: string;
  ultimoAviso: string | null;
  slackTs?: string;
  enviado: boolean;
  escalado?: boolean;
  /** Esperando o Grok Bot do servidor buscar e devolver o contexto. */
  aguardandoGrok?: boolean;
  reconhecidoPor?: string;
  reconhecidoEm?: string;
  silenciadoAte?: string;
  resolvidoEm?: string;
};

type Estado = {
  abertos: Record<string, Incidente>;
  resolvidos: Incidente[];
  /** Quando cada condição foi vista pela primeira vez (para "há X min"). */
  vistoDesde: Record<string, string>;
  ultimoResumo: string | null;
  /** Resumo da manhã esperando o texto do Grok Bot (até 15 min; depois sai com os fatos). */
  resumoPendente: { data: string; fatos: string; desde: string } | null;
  ultimoEventoReprocessar: number;
};

type Condicao = { chave: string; regra: IdRegra; titulo: string; detalhe: string; esperarMin: number; pontual?: boolean };

export type StatusMotor = { ultimaAvaliacao: { em: string; ok: boolean; ms: number; erro?: string } | null };

const ARQUIVO = () => join(pastaDados(), "alertas-estado.json");
const g = globalThis as unknown as { __databridgeMotor?: { rodando: boolean; status: StatusMotor["ultimaAvaliacao"] } };
const runtime = (g.__databridgeMotor ??= { rodando: false, status: null });

/** Regras de EDI leem o dashboard (consultas pesadas): no máximo a cada 5 min. As de banco/API/certificado rodam todo minuto. */
const EDI_A_CADA_MS = 5 * 60_000;
const ediCache = globalThis as unknown as { __databridgeEdi?: { em: number; condicoes: Condicao[] } };

const NOME_SEV: Record<Severidade, string> = { critico: "Crítico", alto: "Alto", medio: "Médio", info: "Info" };

function lerEstado(): Estado {
  const e = lerJson<Estado>(ARQUIVO());
  return {
    abertos: e?.abertos ?? {},
    resolvidos: e?.resolvidos ?? [],
    vistoDesde: e?.vistoDesde ?? {},
    ultimoResumo: e?.ultimoResumo ?? null,
    resumoPendente: e?.resumoPendente ?? null,
    ultimoEventoReprocessar: e?.ultimoEventoReprocessar ?? 0,
  };
}

function salvarEstado(e: Estado) {
  e.resolvidos = e.resolvidos.slice(0, 200);
  escreverJson(ARQUIVO(), e);
}

export function incidentes(): { abertos: Incidente[]; resolvidos: Incidente[] } {
  const e = lerEstado();
  return {
    abertos: Object.values(e.abertos).sort((a, b) => b.abertoEm.localeCompare(a.abertoEm)),
    resolvidos: e.resolvidos.slice(0, 30),
  };
}

export function statusMotor(): StatusMotor {
  return { ultimaAvaliacao: runtime.status };
}

function agoraSp(): { data: string; hora: string } {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return { data: `${v("year")}-${v("month")}-${v("day")}`, hora: `${v("hour") === "24" ? "00" : v("hour")}:${v("minute")}` };
}

function emSilencio(cfg: ConfigAlertas): boolean {
  const h = agoraSp().hora;
  const { silencioDe: de, silencioAte: ate } = cfg;
  if (de === ate) return false;
  return de < ate ? h >= de && h < ate : h >= de || h < ate;
}

function lista(nomes: string[], max = 5) {
  return nomes.length <= max ? nomes.join(", ") : `${nomes.slice(0, max).join(", ")} e mais ${nomes.length - max}`;
}

function minutos(desde: string) {
  return Math.round((Date.now() - Date.parse(desde)) / 60_000);
}

function duracao(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h${min % 60 ? ` ${min % 60} min` : ""}`;
}

// ---------- condições ----------

function condicoesSaude(saude: Saude, cfg: ConfigAlertas, e: Estado): Condicao[] {
  const r = cfg.regras;
  const out: Condicao[] = [];
  for (const s of saude.servicos) {
    if ((s.id === "replica" || s.id === "auth") && r.banco.ativa && s.status === "falha") {
      out.push({ chave: `banco:${s.id}`, regra: "banco", titulo: `${s.nome} sem resposta`, detalhe: s.legenda, esperarMin: r.banco.limite });
    }
    if (s.id === "keycloak" && r.sso.ativa && (s.status === "falha" || s.status === "degradado")) {
      out.push({ chave: "sso", regra: "sso", titulo: `${s.nome}: ${s.destaque.toLowerCase()}`, detalhe: s.legenda, esperarMin: r.sso.limite });
    }
    if (s.id === "local" && r.sincronizacao.ativa && s.status !== "ok" && s.destaque !== "Carga inicial") {
      out.push({
        chave: "sincronizacao",
        regra: "sincronizacao",
        titulo: `Banco local: ${s.destaque.toLowerCase()}`,
        detalhe: `${s.legenda}. As telas voltaram a ler do réplica (mais lento) até a sincronização voltar.`,
        esperarMin: r.sincronizacao.limite,
      });
    }
    if (s.id === "api" && r.api.ativa && (s.status === "falha" || s.status === "degradado")) {
      out.push({
        chave: "api",
        regra: "api",
        titulo: `API Backoffice: ${s.destaque.toLowerCase()}`,
        detalhe: `${s.legenda}. Arquivos vêm do banco e o reprocessamento fica indisponível.`,
        esperarMin: r.api.limite,
      });
    }
  }

  const c = saude.certificado;
  if (r.certificado.ativa && c.diasRestantes != null && c.diasRestantes <= r.certificado.limite) {
    const marco = c.diasRestantes < 0 ? "vencido" : c.diasRestantes <= 1 ? "1" : c.diasRestantes <= 7 ? "7" : String(r.certificado.limite);
    out.push({
      chave: `cert:${marco}`,
      regra: "certificado",
      titulo: c.diasRestantes < 0 ? "Certificado mTLS vencido" : `Certificado mTLS vence em ${c.diasRestantes} dia${c.diasRestantes === 1 ? "" : "s"}`,
      detalhe: "Gere chave e CSR novos e peça a renovação ao suporte (suporte@movingpay.com.br).",
      esperarMin: 0,
    });
  } else if (r.certificado.ativa && !c.presente) {
    out.push({ chave: "cert:ausente", regra: "certificado", titulo: "Certificado mTLS ausente", detalhe: `Arquivo ${c.arquivo} não encontrado.`, esperarMin: 0 });
  }

  if (r["consultas-lentas"].ativa) {
    const desde = Date.now() - 15 * 60_000;
    const lentas = eventos(500).filter((ev) => ev.mensagem.startsWith("Consulta lenta") && Date.parse(ev.em) >= desde);
    if (lentas.length > r["consultas-lentas"].limite) {
      out.push({
        chave: "consultas-lentas",
        regra: "consultas-lentas",
        titulo: `${lentas.length} consultas lentas em 15 min`,
        detalhe: `Mais lenta: ${Math.max(...lentas.map((l) => l.ms ?? 0))} ms (${lentas[0].origem}).`,
        esperarMin: 0,
      });
    }
  }

  if (r.reprocessar.ativa) {
    const falhas = eventos(200).filter((ev) => ev.origem === "reprocessar" && ev.nivel === "erro" && ev.id > e.ultimoEventoReprocessar);
    for (const f of falhas) {
      out.push({ chave: `reprocessar:${f.id}`, regra: "reprocessar", titulo: "Reprocessamento falhou", detalhe: f.mensagem, esperarMin: 0, pontual: true });
    }
  }
  return out;
}

async function condicoesEdi(cfg: ConfigAlertas): Promise<Condicao[]> {
  const r = cfg.regras;
  if (!r.geral.ativa && !r["edi-faltando"].ativa && !r["fila-travada"].ativa) return [];
  const dash = await montarDashboardEdi(lerPeriodo({}));
  const out: Condicao[] = [];

  if (r.geral.ativa && dash.cards.length >= 3) {
    const ruins = dash.cards.filter((c) => c.status !== "operacional");
    const pct = Math.round((ruins.length / dash.cards.length) * 100);
    if (pct >= r.geral.limite) {
      out.push({
        chave: "geral",
        regra: "geral",
        titulo: `Problema geral de EDI: ${ruins.length} de ${dash.cards.length} subadquirentes (${pct}%)`,
        detalhe: lista(ruins.map((c) => `${c.nome}${c.motivoFalha ? ` (${c.motivoFalha})` : ""}`)),
        esperarMin: 0,
      });
    }
  }

  if (r["edi-faltando"].ativa) {
    const faltando = dash.atrasos.filter((a) => a.tipo === "faltando" && a.minutos >= r["edi-faltando"].limite);
    if (faltando.length) {
      out.push({
        chave: `edi-faltando:${faltando[0].dia}`,
        regra: "edi-faltando",
        titulo: `${faltando.length} EDI${faltando.length > 1 ? "s" : ""} não chegou${faltando.length > 1 ? "aram" : ""} no horário`,
        detalhe: lista(faltando.map((a) => `${a.empresa ?? `#${a.customerId}`} ${a.ediRef} (${duracao(a.minutos)} de atraso)`)),
        esperarMin: 0,
      });
    }
  }

  if (r["fila-travada"].ativa) {
    const travados = dash.atrasos.filter((a) => (a.tipo === "travado" || a.tipo === "fila") && a.minutos >= r["fila-travada"].limite);
    if (travados.length) {
      out.push({
        chave: "fila-travada",
        regra: "fila-travada",
        titulo: `${travados.length} arquivo${travados.length > 1 ? "s" : ""} parado${travados.length > 1 ? "s" : ""} na fila`,
        detalhe: lista(travados.map((a) => `${a.empresa ?? `#${a.customerId}`} ${a.arquivo ?? a.ediRef} (${duracao(a.minutos)})`)),
        esperarMin: 0,
      });
    }
  }
  return out;
}

// ---------- mensagens ----------

function nomeRegra(id: IdRegra) {
  return REGRAS.find((d) => d.id === id)?.nome ?? id;
}

function blocos(i: Incidente, cfg: ConfigAlertas, mencionar: boolean) {
  const m = mensagemIncidente({ ...i, nomeRegra: nomeRegra(i.regra) }, cfg.urlPainel, mencionar ? mencoesPlantao() : "");
  return { texto: m.texto, blocos: m.blocos };
}

async function contextoGrok(c: Condicao): Promise<string | null> {
  const log = eventos(60)
    .filter((e) => e.nivel === "erro" || e.nivel === "aviso")
    .slice(0, 15)
    .map((e) => `${e.em.slice(11, 19)} ${e.nivel} ${e.origem}: ${e.mensagem}`)
    .join("\n");
  return perguntarGrok(`Alerta: ${c.titulo}\nFatos: ${c.detalhe}\n\nÚltimos avisos e erros do log:\n${log || "(nenhum)"}`);
}

async function avisar(i: Incidente, cfg: ConfigAlertas, texto?: string) {
  const r = cfg.regras[i.regra];
  if (r.destino === "resumo") return;
  const critico = i.severidade === "critico";
  if (!critico && emSilencio(cfg)) return;
  if (!statusSlack().configurado) return;
  const mencionar = r.destino === "grupo+plantao" && critico;
  if (!i.slackTs) {
    const m = blocos(i, cfg, mencionar);
    i.slackTs = await enviarSlack({ texto: m.texto, blocos: m.blocos });
  } else {
    await enviarSlack({ texto: texto ?? textoThread.continua(minutos(i.abertoEm), i.detalhe), thread: i.slackTs });
  }
  i.enviado = true;
  i.ultimoAviso = new Date().toISOString();
}

// ---------- ciclo ----------

export async function avaliarAlertas(): Promise<{ abertos: number; novos: number }> {
  if (runtime.rodando) return { abertos: -1, novos: 0 };
  runtime.rodando = true;
  const inicio = performance.now();
  const cfg = lerConfig();
  const e = lerEstado();
  let novos = 0;
  try {
    const saude = await verificarSaude();
    const avaliadas = new Set<IdRegra>(["banco", "sso", "api", "certificado", "consultas-lentas", "reprocessar"]);
    const condicoes = condicoesSaude(saude, cfg, e);
    try {
      const ultimo = ediCache.__databridgeEdi;
      if (ultimo && Date.now() - ultimo.em < EDI_A_CADA_MS) {
        condicoes.push(...ultimo.condicoes);
      } else {
        const novas = await condicoesEdi(cfg);
        ediCache.__databridgeEdi = { em: Date.now(), condicoes: novas };
        condicoes.push(...novas);
      }
      avaliadas.add("geral").add("edi-faltando").add("fila-travada");
    } catch (erro) {
      registrar("aviso", "alertas", `Regras de EDI não avaliadas neste ciclo: ${mensagemDeErro(erro)}`);
    }

    const agora = new Date().toISOString();
    const vistas = new Set(condicoes.map((c) => c.chave));

    for (const c of condicoes) {
      const desde = (e.vistoDesde[c.chave] ??= agora);
      if (minutos(desde) < c.esperarMin) continue;
      const r = cfg.regras[c.regra];
      let i = e.abertos[c.chave];
      if (!i) {
        i = {
          chave: c.chave,
          regra: c.regra,
          severidade: r.severidade,
          titulo: c.titulo,
          detalhe: c.detalhe,
          abertoEm: desde,
          atualizadoEm: agora,
          ultimoAviso: null,
          enviado: false,
        };
        e.abertos[c.chave] = i;
        novos += 1;
        registrar(r.severidade === "critico" ? "erro" : "aviso", "alertas", `Incidente aberto: ${c.titulo}`);
        if (cfg.contextoGrok && r.destino !== "resumo") {
          if (modoApi()) i.contexto = (await contextoGrok(c)) ?? undefined;
          else if (tokenGrok()) i.aguardandoGrok = true;
        }
      } else {
        const mudou = i.titulo !== c.titulo;
        i.titulo = c.titulo;
        i.detalhe = c.detalhe;
        i.atualizadoEm = agora;
        if (mudou && i.slackTs) await avisar(i, cfg, textoThread.atualizacao(c.titulo, c.detalhe)).catch(() => undefined);
      }

      const silenciado = i.silenciadoAte && Date.parse(i.silenciadoAte) > Date.now();
      if (!i.enviado && !silenciado) {
        await avisar(i, cfg).catch(() => undefined);
      } else if (i.enviado && !i.reconhecidoPor && !silenciado) {
        if (r.repetirMin > 0 && i.ultimoAviso && minutos(i.ultimoAviso) >= r.repetirMin) {
          await avisar(i, cfg, textoThread.continua(minutos(i.abertoEm), i.detalhe)).catch(() => undefined);
        }
        if (i.severidade === "critico" && cfg.escalarMin > 0 && !i.escalado && minutos(i.abertoEm) >= cfg.escalarMin && i.slackTs) {
          const quem = mencoesPlantao();
          await enviarSlack({ texto: textoThread.escalado(cfg.escalarMin, quem), thread: i.slackTs }).catch(() => undefined);
          i.escalado = true;
        }
      }

      if (c.pontual) {
        const id = Number(c.chave.split(":")[1]);
        if (id > e.ultimoEventoReprocessar) e.ultimoEventoReprocessar = id;
      }
    }

    for (const chave of Object.keys(e.vistoDesde)) if (!vistas.has(chave)) delete e.vistoDesde[chave];

    for (const [chave, i] of Object.entries(e.abertos)) {
      const pontual = i.regra === "reprocessar";
      const regraDesligada = !cfg.regras[i.regra]?.ativa;
      if (vistas.has(chave) && !pontual && !regraDesligada) continue;
      if (!avaliadas.has(i.regra) && !regraDesligada) continue;
      i.resolvidoEm = agora;
      delete e.abertos[chave];
      e.resolvidos.unshift(i);
      if (!pontual) registrar("ok", "alertas", `Resolvido: ${i.titulo} (durou ${duracao(minutos(i.abertoEm))})`);
      const trocouDeMarco = i.regra === "certificado" && [...vistas].some((k) => k.startsWith("cert:"));
      if (!pontual && !regraDesligada && !trocouDeMarco && cfg.avisarResolvido && i.slackTs) {
        await enviarSlack({ texto: textoThread.resolvido(minutos(i.abertoEm)), thread: i.slackTs }).catch(() => undefined);
      }
    }

    await resumoDaManha(cfg, e).catch((erro) => registrar("aviso", "alertas", `Resumo da manhã falhou: ${mensagemDeErro(erro)}`));

    runtime.status = { em: agora, ok: true, ms: Math.round(performance.now() - inicio) };
    return { abertos: Object.keys(e.abertos).length, novos };
  } catch (erro) {
    runtime.status = { em: new Date().toISOString(), ok: false, ms: Math.round(performance.now() - inicio), erro: mensagemDeErro(erro) };
    registrar("erro", "alertas", `Avaliação falhou: ${mensagemDeErro(erro)}`);
    throw erro;
  } finally {
    salvarEstado(e);
    runtime.rodando = false;
  }
}

function fatosDoResumo(e: Estado): string {
  const desde = Date.now() - 86_400_000;
  const abertos = Object.values(e.abertos);
  const resolvidos = e.resolvidos.filter((i) => i.resolvidoEm && Date.parse(i.resolvidoEm) >= desde);
  const erros = eventos(500).filter((ev) => ev.nivel === "erro" && Date.parse(ev.em) >= desde).length;
  return [
    `Abertos agora (${abertos.length}): ${abertos.map((i) => `${NOME_SEV[i.severidade]} ${i.titulo} há ${duracao(minutos(i.abertoEm))}`).join("; ") || "nenhum"}`,
    `Resolvidos nas últimas 24 h (${resolvidos.length}): ${resolvidos.map((i) => i.titulo).slice(0, 8).join("; ") || "nenhum"}`,
    `Erros no log nas últimas 24 h: ${erros}`,
  ].join("\n");
}

async function enviarResumo(cfg: ConfigAlertas, e: Estado, data: string, _fatos: string, texto: string | null) {
  const desde = Date.now() - 86_400_000;
  const m = mensagemResumo({
    data,
    textoGrok: texto,
    abertos: Object.values(e.abertos).map((i) => ({ severidade: i.severidade, titulo: i.titulo, abertoEm: i.abertoEm })),
    resolvidos: e.resolvidos.filter((i) => i.resolvidoEm && Date.parse(i.resolvidoEm) >= desde).map((i) => i.titulo),
    erros: eventos(500).filter((ev) => ev.nivel === "erro" && Date.parse(ev.em) >= desde).length,
    urlPainel: cfg.urlPainel,
  });
  await enviarSlack({ texto: m.texto, blocos: m.blocos });
  e.ultimoResumo = data;
  e.resumoPendente = null;
}

async function resumoDaManha(cfg: ConfigAlertas, e: Estado) {
  if (!cfg.resumoManha || !statusSlack().configurado) return;
  const { data, hora } = agoraSp();
  if (e.ultimoResumo === data) return;

  // Esperando o Grok Bot: passou de 15 min, sai com os fatos mesmo.
  if (e.resumoPendente?.data === data) {
    if (minutos(e.resumoPendente.desde) >= 15) await enviarResumo(cfg, e, data, e.resumoPendente.fatos, null);
    return;
  }
  if (hora < cfg.resumoHora) return;

  const fatos = fatosDoResumo(e);
  if (cfg.contextoGrok && modoApi()) {
    const texto = await perguntarGrok(`Escreva o resumo da manhã do DataBridge para o time de suporte, em até 4 frases, a partir destes fatos:\n${fatos}`, 260);
    await enviarResumo(cfg, e, data, fatos, texto);
  } else if (cfg.contextoGrok && tokenGrok()) {
    e.resumoPendente = { data, fatos, desde: new Date().toISOString() };
  } else {
    await enviarResumo(cfg, e, data, fatos, null);
  }
}

// ---------- Grok Bot do servidor (contrato em docs/grok-alertas.md) ----------

export function pendentesParaGrok() {
  registrarContatoGrok();
  const e = lerEstado();
  return {
    instrucoes:
      "Para cada incidente, escreva no máximo 2 frases em português: causa mais provável e o que olhar primeiro, só com base nos fatos e no log. " +
      "Sem markdown e sem emoji. Se não der para saber, diga isso. Para o resumo, até 4 frases a partir dos fatos.",
    incidentes: Object.values(e.abertos)
      .filter((i) => i.aguardandoGrok)
      .map((i) => ({ chave: i.chave, regra: i.regra, severidade: i.severidade, titulo: i.titulo, detalhe: i.detalhe, abertoEm: i.abertoEm })),
    resumo: e.resumoPendente ? { data: e.resumoPendente.data, fatos: e.resumoPendente.fatos } : null,
    log: eventos(80)
      .filter((ev) => ev.nivel === "erro" || ev.nivel === "aviso")
      .slice(0, 20)
      .map((ev) => ({ em: ev.em, nivel: ev.nivel, origem: ev.origem, mensagem: ev.mensagem })),
  };
}

export async function receberContexto(chave: string, texto: string) {
  registrarContatoGrok();
  const e = lerEstado();
  const i = e.abertos[chave];
  if (!i) throw new Error("Incidente não está mais aberto.");
  i.contexto = texto.trim().slice(0, 900);
  i.aguardandoGrok = false;
  salvarEstado(e);
  registrarRespostaGrok(true);
  if (i.slackTs) await enviarSlack({ texto: textoThread.grok(i.contexto), thread: i.slackTs }).catch(() => undefined);
}

export async function receberResumo(texto: string) {
  registrarContatoGrok();
  const e = lerEstado();
  if (!e.resumoPendente) throw new Error("Nenhum resumo pendente.");
  await enviarResumo(lerConfig(), e, e.resumoPendente.data, e.resumoPendente.fatos, texto.trim().slice(0, 1500));
  salvarEstado(e);
  registrarRespostaGrok(true);
}

// ---------- ações da tela ----------

export async function reconhecer(chave: string, quem: string) {
  const e = lerEstado();
  const i = e.abertos[chave];
  if (!i) throw new Error("Incidente não está mais aberto.");
  i.reconhecidoPor = quem;
  i.reconhecidoEm = new Date().toISOString();
  salvarEstado(e);
  registrar("info", "alertas", `${quem} reconheceu: ${i.titulo}`);
  if (i.slackTs) await enviarSlack({ texto: textoThread.reconhecido(quem), thread: i.slackTs }).catch(() => undefined);
}

export async function silenciar(chave: string, minutosSilencio: number, quem: string) {
  const e = lerEstado();
  const i = e.abertos[chave];
  if (!i) throw new Error("Incidente não está mais aberto.");
  i.silenciadoAte = new Date(Date.now() + minutosSilencio * 60_000).toISOString();
  salvarEstado(e);
  registrar("info", "alertas", `${quem} silenciou por ${duracao(minutosSilencio)}: ${i.titulo}`);
  if (i.slackTs) await enviarSlack({ texto: textoThread.silenciado(minutosSilencio, quem), thread: i.slackTs }).catch(() => undefined);
}

export async function testarSlack(quem: string) {
  await enviarSlack(mensagemTeste(quem, lerConfig().urlPainel));
}

export async function testarGrok(): Promise<string> {
  if (!modoApi()) {
    throw new Error("No modo servidor quem chama é o Grok Bot: veja o último contato no cartão. Para testar, peça ao bot para rodar GET /api/v1/alertas/pendentes.");
  }
  const r = await perguntarGrok("Responda só com: Grok funcionando, pronto para os alertas do DataBridge.", 40);
  if (!r) throw new Error("Sem resposta do Grok: veja GROK_API_URL, GROK_API_KEY e GROK_MODEL no .env.");
  return r;
}

export function regrasAtivas(cfg = lerConfig()) {
  return REGRAS.filter((d) => !d.emBreve && cfg.regras[d.id].ativa).length;
}
