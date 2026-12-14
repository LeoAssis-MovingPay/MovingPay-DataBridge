"use client";

import { Fragment, useState, type ReactNode } from "react";
import type { Bloco } from "@/lib/alertas/mensagens";

export type ExemploSlack = { id: string; nome: string; blocos: Bloco[]; respostas: string[] };

/** mrkdwn do Slack → React (só o que as mensagens usam: *negrito*, _itálico_, <url|texto>, menções e quebras). */
function mrkdwn(texto: string): ReactNode {
  return texto.split("\n").map((linha, n) => (
    <Fragment key={n}>
      {n ? <br /> : null}
      {linha.split(/(<[^>]+>|\*[^*\n]+\*|_[^_\n]+_)/g).map((p, k) => {
        if (/^<[@!]/.test(p)) return <span key={k} className="sk-mencao">@plantão</span>;
        const link = /^<([^|>]+)\|([^>]+)>$/.exec(p);
        if (link) return <span key={k} className="sk-link">{link[2]}</span>;
        if (/^\*[^*]+\*$/.test(p)) return <strong key={k}>{p.slice(1, -1)}</strong>;
        if (/^_[^_]+_$/.test(p)) return <em key={k}>{p.slice(1, -1)}</em>;
        return <Fragment key={k}>{p}</Fragment>;
      })}
    </Fragment>
  ));
}

function Blocos({ blocos }: { blocos: Bloco[] }) {
  return (
    <>
      {blocos.map((b, i) => {
        if (b.type === "header") return <div key={i} className="sk-header">{b.text.text}</div>;
        if (b.type === "divider") return <hr key={i} className="sk-divider" />;
        if (b.type === "context") return <div key={i} className="sk-context">{mrkdwn(b.elements.map((e) => e.text).join("  "))}</div>;
        return (
          <div key={i} className="sk-section">
            {b.text ? <div>{mrkdwn(b.text.text)}</div> : null}
            {b.fields ? (
              <div className="sk-fields">
                {b.fields.map((f, k) => (
                  <div key={k}>{mrkdwn(f.text)}</div>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

export function PreviaSlack({ exemplos }: { exemplos: ExemploSlack[] }) {
  const [atual, setAtual] = useState(exemplos[0]?.id);
  const ex = exemplos.find((e) => e.id === atual) ?? exemplos[0];
  if (!ex) return null;
  return (
    <section className="mon-cartao sk-caixa">
      <div className="mon-cartao-topo">
        <h3>Prévia no Slack</h3>
        <div className="mon-seg" role="group" aria-label="Exemplo">
          {exemplos.map((e) => (
            <button key={e.id} type="button" data-ativo={e.id === ex.id ? "sim" : "nao"} onClick={() => setAtual(e.id)}>
              {e.nome}
            </button>
          ))}
        </div>
      </div>
      <div className="sk-msg">
        <div className="sk-avatar" aria-hidden="true">
          M
        </div>
        <div className="sk-corpo">
          <div className="sk-autor">
            <strong>DataBridge Alertas</strong> <span className="sk-app">APP</span> <span className="sk-hora">09:42</span>
          </div>
          <Blocos blocos={ex.blocos} />
          {ex.respostas.length ? (
            <div className="sk-thread">
              <span className="sk-thread-rotulo">
                {ex.respostas.length} resposta{ex.respostas.length > 1 ? "s" : ""} na thread
              </span>
              {ex.respostas.map((r, i) => (
                <div key={i} className="sk-resposta">
                  {mrkdwn(r)}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <p className="nota">Exemplo com dados fictícios, no mesmo formato que o DataBridge envia. No Slack, os links e as menções ficam clicáveis.</p>
    </section>
  );
}
