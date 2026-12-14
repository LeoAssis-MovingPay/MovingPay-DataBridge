"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ConfigAlertas, ConfigRegra, DefinicaoRegra, Destino, IdRegra, Severidade } from "@/lib/alertas/config";
import type { StatusGrok } from "@/lib/alertas/grok";
import type { Incidente, StatusMotor } from "@/lib/alertas/motor";
import type { StatusSlack } from "@/lib/alertas/slack";
import { PreviaSlack, type ExemploSlack } from "@/components/PreviaSlack";

type Props = {
  config: ConfigAlertas;
  regras: DefinicaoRegra[];
  incidentes: { abertos: Incidente[]; resolvidos: Incidente[] };
  status: { slack: StatusSlack; grok: StatusGrok; motor: StatusMotor; regrasAtivas: number };
  exemplos: ExemploSlack[];
};

const SEV: { id: Severidade; nome: string }[] = [
  { id: "critico", nome: "Crítico" },
  { id: "alto", nome: "Alto" },
  { id: "medio", nome: "Médio" },
  { id: "info", nome: "Info" },
];

const DESTINO: { id: Destino; nome: string }[] = [
  { id: "grupo", nome: "Grupo" },
  { id: "grupo+plantao", nome: "Grupo + plantão" },
  { id: "resumo", nome: "Só no resumo" },
];

const TOM_SEV: Record<Severidade, string> = { critico: "erro", alto: "aviso", medio: "info", info: "neutro" };

function quando(iso: string | undefined | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function ha(iso: string, agora: number) {
  const m = Math.max(0, Math.round((agora - Date.parse(iso)) / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d`;
}

function Pilula({ tom, children }: { tom: string; children: React.ReactNode }) {
  return (
    <span className="mon-pilula" data-tom={tom}>
      {children}
    </span>
  );
}

export function PainelAlertas({ config, regras, incidentes, status, exemplos }: Props) {
  const router = useRouter();
  const [cfg, setCfg] = useState(config);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<{ tom: "ok" | "erro"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [agora] = useState(() => Date.now());
  const alterado = JSON.stringify(cfg) !== JSON.stringify(config);

  function regra(id: IdRegra, parte: Partial<ConfigRegra>) {
    setCfg((c) => ({ ...c, regras: { ...c.regras, [id]: { ...c.regras[id], ...parte } } }));
  }

  async function chamar(url: string, metodo: string, corpo: unknown, chave: string) {
    setOcupado(chave);
    setAviso(null);
    try {
      const r = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      const json = (await r.json().catch(() => ({}))) as { ok?: boolean; erro?: string; mensagem?: string };
      if (!r.ok || json.ok === false) throw new Error(json.erro || `HTTP ${r.status}`);
      setAviso({ tom: "ok", texto: json.mensagem ?? "Feito." });
      router.refresh();
      return true;
    } catch (e) {
      setAviso({ tom: "erro", texto: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setOcupado(null);
    }
  }

  async function salvar() {
    setSalvando(true);
    const ok = await chamar("/api/alertas/config", "PUT", cfg, "salvar");
    if (ok) setAviso({ tom: "ok", texto: "Configuração salva. Vale a partir da próxima checagem (até 60 s)." });
    setSalvando(false);
  }

  const { slack, grok, motor } = status;

  return (
    <main className="pagina mon">
      <header className="mon-topo">
        <div>
          <h1>Alertas</h1>
          <p>As regras decidem quando avisar no Slack. O Grok só escreve o contexto e o resumo da manhã.</p>
        </div>
      </header>

      {aviso ? (
        <div className="mon-aviso" role="status" data-tom={aviso.tom}>
          <div>
            <span>{aviso.texto}</span>
          </div>
        </div>
      ) : null}

      <section className="mon-dupla alr-status" aria-label="Status do envio">
        <section className="mon-cartao">
          <div className="mon-cartao-topo">
            <div>
              <h3>Slack</h3>
              <code>app DataBridge Alertas</code>
            </div>
            <Pilula tom={!slack.configurado ? "neutro" : slack.ultimoEnvio && !slack.ultimoEnvio.ok ? "erro" : "ok"}>
              {!slack.configurado ? "Não configurado" : slack.ultimoEnvio && !slack.ultimoEnvio.ok ? "Falhando" : "Pronto"}
            </Pilula>
          </div>
          <dl className="mon-linhas">
            <div>
              <dt>Onde chega</dt>
              <dd>
                {slack.canal
                  ? `grupo ${slack.canal}`
                  : slack.destinatarios
                    ? `conversa com ${slack.destinatarios} pessoa${slack.destinatarios > 1 ? "s" : ""}`
                    : "SLACK_CANAL ou SLACK_USUARIOS vazio"}
              </dd>
            </div>
            <div>
              <dt>Plantão (menção nos críticos)</dt>
              <dd>{slack.plantao ? `${slack.plantao} pessoa${slack.plantao > 1 ? "s" : ""}` : "ninguém"}</dd>
            </div>
            <div>
              <dt>Último envio</dt>
              <dd data-tom={slack.ultimoEnvio ? (slack.ultimoEnvio.ok ? "ok" : "erro") : "neutro"}>
                {slack.ultimoEnvio ? `${quando(slack.ultimoEnvio.em)} · ${slack.ultimoEnvio.ok ? "entregue" : slack.ultimoEnvio.erro}` : "nenhum desde que o app subiu"}
              </dd>
            </div>
          </dl>
          <button type="button" className="mon-botao" disabled={!slack.configurado || ocupado === "slack"} onClick={() => void chamar("/api/alertas/teste", "POST", { alvo: "slack" }, "slack")}>
            {ocupado === "slack" ? "Enviando…" : "Enviar mensagem de teste"}
          </button>
        </section>

        <section className="mon-cartao">
          <div className="mon-cartao-topo">
            <div>
              <h3>Grok</h3>
              <code>{grok.modo === "api" ? `API · ${grok.modelo}` : grok.modo === "servidor" ? "Grok Bot do servidor" : "desligado"}</code>
            </div>
            <Pilula
              tom={
                grok.modo === "desligado"
                  ? "neutro"
                  : grok.modo === "servidor" && (!grok.ultimoContato || Date.parse(grok.ultimoContato) < agora - 10 * 60_000)
                    ? "aviso"
                    : grok.ultimaResposta && !grok.ultimaResposta.ok
                      ? "aviso"
                      : "ok"
              }
            >
              {grok.modo === "desligado"
                ? "Não configurado"
                : grok.modo === "servidor" && !grok.ultimoContato
                  ? "Sem contato ainda"
                  : grok.modo === "servidor" && Date.parse(grok.ultimoContato ?? "") < agora - 10 * 60_000
                    ? "Sem contato há +10 min"
                    : "Conectado"}
            </Pilula>
          </div>
          <dl className="mon-linhas">
            {grok.modo === "servidor" ? (
              <div>
                <dt>Último contato do bot</dt>
                <dd>{grok.ultimoContato ? quando(grok.ultimoContato) : "ainda não chamou"}</dd>
              </div>
            ) : null}
            <div>
              <dt>Último texto recebido</dt>
              <dd data-tom={grok.ultimaResposta ? (grok.ultimaResposta.ok ? "ok" : "aviso") : "neutro"}>
                {grok.ultimaResposta
                  ? `${quando(grok.ultimaResposta.em)}${grok.ultimaResposta.ok ? (grok.ultimaResposta.ms ? ` · ${grok.ultimaResposta.ms} ms` : "") : ` · ${grok.ultimaResposta.erro}`}`
                  : "nenhum ainda"}
              </dd>
            </div>
            <div>
              <dt>Recebe</dt>
              <dd>resumo do incidente e linhas do log</dd>
            </div>
            <div>
              <dt>Se não responder</dt>
              <dd>o alerta sai igual; o contexto chega depois na thread</dd>
            </div>
          </dl>
          {grok.modo === "api" ? (
            <button type="button" className="mon-botao" disabled={ocupado === "grok"} onClick={() => void chamar("/api/alertas/teste", "POST", { alvo: "grok" }, "grok")}>
              {ocupado === "grok" ? "Perguntando…" : "Testar Grok"}
            </button>
          ) : (
            <p className="nota">O bot chama <code>/api/v1/alertas/pendentes</code> com o token do .env (contrato em docs/grok-alertas.md).</p>
          )}
        </section>

        <section className="mon-cartao">
          <div className="mon-cartao-topo">
            <div>
              <h3>Motor de regras</h3>
              <code>checa a cada 60 s</code>
            </div>
            <Pilula tom={!motor.ultimaAvaliacao ? "neutro" : motor.ultimaAvaliacao.ok ? "ok" : "erro"}>
              {!motor.ultimaAvaliacao ? "Aguardando" : motor.ultimaAvaliacao.ok ? "Rodando" : "Com erro"}
            </Pilula>
          </div>
          <dl className="mon-linhas">
            <div>
              <dt>Regras ativas</dt>
              <dd>
                {status.regrasAtivas} de {regras.filter((r) => !r.emBreve).length}
              </dd>
            </div>
            <div>
              <dt>Incidentes abertos</dt>
              <dd data-tom={incidentes.abertos.length ? "aviso" : "ok"}>{incidentes.abertos.length}</dd>
            </div>
            <div>
              <dt>Última avaliação</dt>
              <dd data-tom={motor.ultimaAvaliacao && !motor.ultimaAvaliacao.ok ? "erro" : "neutro"}>
                {motor.ultimaAvaliacao
                  ? `${quando(motor.ultimaAvaliacao.em)} · ${motor.ultimaAvaliacao.ok ? `${motor.ultimaAvaliacao.ms} ms` : motor.ultimaAvaliacao.erro}`
                  : "ainda não rodou"}
              </dd>
            </div>
          </dl>
          <button type="button" className="mon-botao" onClick={() => router.refresh()}>
            Atualizar
          </button>
        </section>
      </section>

      <section className="mon-log">
        <div className="mon-log-topo">
          <h2>Incidentes abertos</h2>
          <span className="nota">{incidentes.abertos.length}</span>
        </div>
        {incidentes.abertos.length === 0 ? (
          <p className="nota">Nenhum incidente aberto.</p>
        ) : (
          incidentes.abertos.map((i) => (
            <div key={i.chave} className="alr-incidente">
              <Pilula tom={TOM_SEV[i.severidade]}>{SEV.find((s) => s.id === i.severidade)?.nome}</Pilula>
              <div className="alr-incidente-texto">
                <strong>{i.titulo}</strong>
                <span>
                  {i.detalhe} · aberto há {ha(i.abertoEm, agora)}
                  {i.enviado ? "" : " · ainda não enviado"}
                </span>
                {i.contexto ? <em>Grok: {i.contexto}</em> : null}
              </div>
              <span className="alr-incidente-estado">
                {i.reconhecidoPor
                  ? `Reconhecido por ${i.reconhecidoPor}`
                  : i.silenciadoAte && Date.parse(i.silenciadoAte) > agora
                    ? `Silenciado até ${quando(i.silenciadoAte)}`
                    : ""}
              </span>
              <div className="alr-incidente-acoes">
                {!i.reconhecidoPor ? (
                  <button type="button" className="mon-botao" disabled={ocupado === i.chave} onClick={() => void chamar("/api/alertas/incidente", "POST", { chave: i.chave, acao: "reconhecer" }, i.chave)}>
                    Reconhecer
                  </button>
                ) : null}
                <button type="button" className="mon-botao" disabled={ocupado === i.chave} onClick={() => void chamar("/api/alertas/incidente", "POST", { chave: i.chave, acao: "silenciar", minutos: 60 }, i.chave)}>
                  Silenciar 1 h
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="mon-log">
        <div className="mon-log-topo">
          <h2>Regras</h2>
        </div>
        <div className="mon-tabela-caixa">
          <table className="mon-tabela alr-regras">
            <thead>
              <tr>
                <th scope="col">Ativa</th>
                <th scope="col">Regra</th>
                <th scope="col">Quando dispara</th>
                <th scope="col">Severidade</th>
                <th scope="col">Para quem</th>
                <th scope="col">Repetir a cada</th>
              </tr>
            </thead>
            <tbody>
              {regras.map((d) => {
                const r = cfg.regras[d.id];
                const off = d.emBreve || !r.ativa;
                return (
                  <tr key={d.id} data-off={off ? "sim" : "nao"}>
                    <td>
                      <input
                        type="checkbox"
                        checked={r.ativa}
                        disabled={d.emBreve}
                        onChange={(e) => regra(d.id, { ativa: e.target.checked })}
                        aria-label={`Ativar ${d.nome}`}
                      />
                    </td>
                    <th scope="row">
                      {d.nome}
                      {d.emBreve ? <span className="alr-embreve">em breve</span> : null}
                    </th>
                    <td>
                      <span className="alr-quando">
                        {d.quando}
                        {d.unidade !== "—" ? (
                          <>
                            <input
                              type="number"
                              min={0}
                              value={r.limite}
                              disabled={d.emBreve}
                              onChange={(e) => regra(d.id, { limite: Number(e.target.value) })}
                              aria-label={`Limite de ${d.nome}`}
                            />
                            <span>{d.unidade}</span>
                          </>
                        ) : null}
                      </span>
                    </td>
                    <td>
                      <select value={r.severidade} disabled={d.emBreve} onChange={(e) => regra(d.id, { severidade: e.target.value as Severidade })} aria-label={`Severidade de ${d.nome}`}>
                        {SEV.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.nome}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select value={r.destino} disabled={d.emBreve} onChange={(e) => regra(d.id, { destino: e.target.value as Destino })} aria-label={`Destino de ${d.nome}`}>
                        {DESTINO.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.nome}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <span className="alr-quando">
                        <input
                          type="number"
                          min={0}
                          value={r.repetirMin}
                          disabled={d.emBreve}
                          onChange={(e) => regra(d.id, { repetirMin: Number(e.target.value) })}
                          aria-label={`Repetir ${d.nome} a cada`}
                        />
                        <span>min</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="nota">Cada alerta vira um incidente: uma mensagem só, atualizações na thread e ✅ quando resolve. Repetir = 0 avisa uma vez só.</p>
      </section>

      <div className="alr-dupla">
      <section className="mon-cartao alr-geral">
        <h3>Envio</h3>
        <label>
          <span>
            Horário silencioso<small>só crítico nesse intervalo</small>
          </span>
          <span className="alr-par">
            <input type="time" value={cfg.silencioDe} onChange={(e) => setCfg({ ...cfg, silencioDe: e.target.value })} aria-label="Silêncio a partir de" />
            até
            <input type="time" value={cfg.silencioAte} onChange={(e) => setCfg({ ...cfg, silencioAte: e.target.value })} aria-label="Silêncio até" />
          </span>
        </label>
        <label>
          <span>
            Escalar se ninguém reconhecer<small>menciona o plantão de novo (críticos); 0 desliga</small>
          </span>
          <span className="alr-par">
            <input type="number" min={0} value={cfg.escalarMin} onChange={(e) => setCfg({ ...cfg, escalarMin: Number(e.target.value) })} aria-label="Escalar após minutos" />
            min
          </span>
        </label>
        <label>
          <span>
            Resumo da manhã<small>o que aconteceu e o que segue aberto</small>
          </span>
          <span className="alr-par">
            <input type="time" value={cfg.resumoHora} onChange={(e) => setCfg({ ...cfg, resumoHora: e.target.value })} aria-label="Hora do resumo" />
            <input type="checkbox" checked={cfg.resumoManha} onChange={(e) => setCfg({ ...cfg, resumoManha: e.target.checked })} aria-label="Enviar resumo da manhã" />
          </span>
        </label>
        <label>
          <span>
            Avisar quando resolver<small>✅ na mesma thread</small>
          </span>
          <input type="checkbox" checked={cfg.avisarResolvido} onChange={(e) => setCfg({ ...cfg, avisarResolvido: e.target.checked })} />
        </label>
        <label>
          <span>
            Contexto do Grok no alerta<small>2 frases de provável causa</small>
          </span>
          <input type="checkbox" checked={cfg.contextoGrok} onChange={(e) => setCfg({ ...cfg, contextoGrok: e.target.checked })} />
        </label>
        <label>
          <span>
            Endereço do painel<small>vai no link das mensagens</small>
          </span>
          <input type="url" value={cfg.urlPainel} onChange={(e) => setCfg({ ...cfg, urlPainel: e.target.value })} className="alr-url" />
        </label>
      </section>
        <PreviaSlack exemplos={exemplos} />
      </div>

      <div className="alr-salvar">
        <button type="button" className="mon-botao alr-primario" disabled={!alterado || salvando} onClick={() => void salvar()}>
          {salvando ? "Salvando…" : "Salvar configuração"}
        </button>
        {alterado ? (
          <button type="button" className="mon-botao" onClick={() => setCfg(config)}>
            Descartar mudanças
          </button>
        ) : null}
      </div>

      {incidentes.resolvidos.length ? (
        <section className="mon-log">
          <div className="mon-log-topo">
            <h2>Resolvidos recentemente</h2>
          </div>
          <div className="mon-tabela-caixa">
            <table className="mon-tabela">
              <thead>
                <tr>
                  <th scope="col">Incidente</th>
                  <th scope="col">Aberto</th>
                  <th scope="col">Resolvido</th>
                  <th scope="col">Reconhecido por</th>
                </tr>
              </thead>
              <tbody>
                {incidentes.resolvidos.map((i) => (
                  <tr key={`${i.chave}-${i.resolvidoEm}`}>
                    <td>{i.titulo}</td>
                    <td className="mono">{quando(i.abertoEm)}</td>
                    <td className="mono">{quando(i.resolvidoEm)}</td>
                    <td>{i.reconhecidoPor ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </main>
  );
}
