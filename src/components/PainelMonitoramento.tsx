"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { NivelLog } from "@/lib/registro";
import type { Saude, Servico, StatusServico, Tom } from "@/lib/saude";

const INTERVALO_MS = 30_000;

const PILULA: Record<StatusServico, { texto: string; tom: Tom }> = {
  ok: { texto: "Saudável", tom: "ok" },
  degradado: { texto: "Degradado", tom: "aviso" },
  falha: { texto: "Em falha", tom: "erro" },
  desligado: { texto: "Não configurado", tom: "neutro" },
};

const NIVEIS: { id: NivelLog | "todos"; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "erro", label: "Erros" },
  { id: "aviso", label: "Avisos" },
  { id: "info", label: "Info" },
];

function hora(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

function dataHora(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function haQuanto(iso: string, agora: number) {
  const s = Math.max(0, Math.round((agora - Date.parse(iso)) / 1000));
  if (s < 60) return `há ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `há ${h} h ${m % 60} min`;
  return `há ${Math.floor(h / 24)} d ${h % 24} h`;
}

function Pilula({ status }: { status: StatusServico }) {
  const p = PILULA[status];
  return (
    <span className="mon-pilula" data-tom={p.tom}>
      <IconeTom tom={p.tom} />
      {p.texto}
    </span>
  );
}

function IconeTom({ tom }: { tom: Tom }) {
  const d = tom === "ok" ? "M5 12.5l4.5 4.5L19 7" : tom === "erro" ? "M7 7l10 10M17 7L7 17" : tom === "aviso" ? "M12 7v6M12 16.5v.5" : "M7 12h10";
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Historico({ amostras }: { amostras: (number | null)[] }) {
  const max = Math.max(1, ...amostras.map((v) => v ?? 0));
  const vazios = Math.max(0, 30 - amostras.length);
  return (
    <div className="mon-hist" aria-label={`Últimas ${amostras.length} checagens`}>
      {Array.from({ length: vazios }, (_, i) => (
        <span key={`v${i}`} data-vazio="sim" />
      ))}
      {amostras.map((v, i) => (
        <span
          key={i}
          data-falha={v == null ? "sim" : "nao"}
          style={{ height: v == null ? "100%" : `${Math.max(8, (v / max) * 100)}%` }}
          title={v == null ? "falhou" : `${v} ms`}
        />
      ))}
    </div>
  );
}

function CartaoServico({ s }: { s: Servico }) {
  return (
    <section className="mon-cartao" data-status={s.status}>
      <div className="mon-cartao-topo">
        <div>
          <h3>{s.nome}</h3>
          <code>{s.alvo}</code>
        </div>
        <Pilula status={s.status} />
      </div>
      <div className="mon-destaque">
        <strong>{s.destaque}</strong>
        <span>{s.legenda}</span>
      </div>
      <Historico amostras={s.amostras} />
      {s.linhas.length ? (
        <dl className="mon-linhas">
          {s.linhas.map((l) => (
            <div key={l.rotulo}>
              <dt>{l.rotulo}</dt>
              <dd data-tom={l.tom ?? "neutro"}>{l.valor}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

export function PainelMonitoramento({ inicial }: { inicial: Saude }) {
  const [saude, setSaude] = useState(inicial);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [nivel, setNivel] = useState<NivelLog | "todos">("todos");
  const [busca, setBusca] = useState("");
  const [agora, setAgora] = useState(() => Date.parse(inicial.verificadoEm));

  const atualizar = useCallback(async (forcar: boolean) => {
    setCarregando(true);
    try {
      const r = await fetch(`/api/saude${forcar ? "?forcar=1" : ""}`, { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setSaude((await r.json()) as Saude);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    const t = setInterval(() => void atualizar(false), INTERVALO_MS);
    const r = setInterval(() => setAgora(Date.now()), 1000);
    return () => {
      clearInterval(t);
      clearInterval(r);
    };
  }, [atualizar]);

  const contagem = useMemo(() => {
    const c = { erro: 0, aviso: 0, info: 0, ok: 0 };
    for (const e of saude.eventos) c[e.nivel] += 1;
    return c;
  }, [saude.eventos]);

  const linhas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return saude.eventos.filter((e) => {
      if (nivel === "info" ? e.nivel !== "info" && e.nivel !== "ok" : nivel !== "todos" && e.nivel !== nivel) return false;
      if (termo && !`${e.origem} ${e.mensagem}`.toLowerCase().includes(termo)) return false;
      return true;
    });
  }, [saude.eventos, nivel, busca]);

  const ativos = saude.servicos.filter((s) => s.status !== "desligado").length;
  const cert = saude.certificado;
  const pctCert = cert.diasRestantes == null ? 100 : Math.min(100, Math.max(0, 100 - (cert.diasRestantes / 365) * 100));

  return (
    <main className="pagina mon">
      <header className="mon-topo">
        <div>
          <h1>Monitoramento</h1>
          <p>
            Verificado {haQuanto(saude.verificadoEm, agora)} · atualiza a cada 30 s
            {erro ? <span className="mon-erro-rede"> · falha ao atualizar ({erro})</span> : null}
          </p>
        </div>
        <button type="button" className="mon-botao" onClick={() => void atualizar(true)} disabled={carregando}>
          <svg viewBox="0 0 24 24" aria-hidden="true" data-girando={carregando ? "sim" : "nao"}>
            <path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" />
          </svg>
          {carregando ? "Verificando…" : "Verificar agora"}
        </button>
      </header>

      <div className="mon-aviso" role="status" data-tom={saude.alerta ? (saude.servicos.some((s) => s.status === "falha") ? "erro" : "aviso") : "ok"}>
        <IconeTom tom={saude.alerta ? (saude.servicos.some((s) => s.status === "falha") ? "erro" : "aviso") : "ok"} />
        <div>
          <strong>
            {saude.saudaveis} de {ativos} serviços saudáveis
          </strong>
          <span>{saude.alerta ?? "Bancos, SSO e API respondendo normalmente."}</span>
        </div>
      </div>

      <section className="mon-grade" aria-label="Dependências">
        {saude.servicos.map((s) => (
          <CartaoServico key={s.id} s={s} />
        ))}
      </section>

      <div className="mon-dupla">
        <section className="mon-cartao" data-status={cert.status}>
          <div className="mon-cartao-topo">
            <h3>Certificado mTLS</h3>
            <Pilula status={cert.status} />
          </div>
          <div className="mon-destaque">
            <strong>
              {!cert.presente
                ? "Ausente"
                : cert.diasRestantes == null
                  ? "Ilegível"
                  : cert.diasRestantes < 0
                    ? "Vencido"
                    : `${cert.diasRestantes} dias`}
            </strong>
            <span>{cert.presente && cert.diasRestantes != null && cert.diasRestantes >= 0 ? "até vencer · validade de 365 dias" : cert.erro ?? "renove com o suporte"}</span>
          </div>
          <div className="mon-barra" aria-hidden="true">
            <span style={{ width: `${pctCert}%` }} data-tom={PILULA[cert.status].tom} />
          </div>
          <dl className="mon-linhas">
            <div>
              <dt>Arquivo</dt>
              <dd>
                <code>{cert.arquivo}</code>
              </dd>
            </div>
            <div>
              <dt>CN</dt>
              <dd>
                <code>{cert.cn ?? "—"}</code>
              </dd>
            </div>
            <div>
              <dt>{cert.diasRestantes != null && cert.diasRestantes < 0 ? "Venceu em" : "Vence em"}</dt>
              <dd>{cert.validoAte ? new Date(cert.validoAte).toLocaleDateString("pt-BR") : "—"}</dd>
            </div>
            <div>
              <dt>Aviso de renovação</dt>
              <dd>30 dias antes</dd>
            </div>
          </dl>
        </section>

        <section className="mon-cartao" data-status="ok">
          <div className="mon-cartao-topo">
            <h3>Aplicação</h3>
            <Pilula status="ok" />
          </div>
          <div className="mon-destaque">
            <strong>No ar</strong>
            <span>{haQuanto(saude.app.noArDesde, agora)}</span>
          </div>
          <dl className="mon-linhas">
            <div>
              <dt>Versão</dt>
              <dd>
                <code>{saude.app.versao}</code>
              </dd>
            </div>
            <div>
              <dt>No ar desde</dt>
              <dd>{dataHora(saude.app.noArDesde)}</dd>
            </div>
            <div>
              <dt>Memória</dt>
              <dd>{saude.app.memoriaMb} MB</dd>
            </div>
            <div>
              <dt>Node</dt>
              <dd>{saude.app.node}</dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="mon-log">
        <div className="mon-log-topo">
          <h2>Log</h2>
          <div className="mon-filtros">
            <div className="mon-seg" role="group" aria-label="Nível">
              {NIVEIS.map((n) => (
                <button key={n.id} type="button" data-ativo={nivel === n.id ? "sim" : "nao"} onClick={() => setNivel(n.id)}>
                  {n.label}
                  {n.id === "erro" || n.id === "aviso" ? <span>{contagem[n.id]}</span> : null}
                </button>
              ))}
            </div>
            <label className="mon-busca">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar no log" aria-label="Buscar no log" />
            </label>
          </div>
        </div>
        <div className="mon-tabela-caixa">
          <table className="mon-tabela">
            <thead>
              <tr>
                <th scope="col">Hora</th>
                <th scope="col">Nível</th>
                <th scope="col">Origem</th>
                <th scope="col">Mensagem</th>
                <th scope="col" className="num">
                  Duração
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.length === 0 ? (
                <tr>
                  <td colSpan={5} className="mon-vazio">
                    Nada no log com esse filtro.
                  </td>
                </tr>
              ) : (
                linhas.map((e) => (
                  <tr key={e.id}>
                    <td className="mono" title={new Date(e.em).toLocaleString("pt-BR")}>
                      {hora(e.em)}
                    </td>
                    <td>
                      <span className="mon-nivel" data-nivel={e.nivel}>
                        {e.nivel.toUpperCase()}
                      </span>
                    </td>
                    <td className="mono mon-origem">{e.origem}</td>
                    <td>{e.mensagem}</td>
                    <td className="mono num">{e.ms != null ? `${e.ms} ms` : "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <p className="nota">Guarda os últimos 500 eventos desde que o app subiu. Tudo também sai em <code>docker logs</code>.</p>
      </section>
    </main>
  );
}
