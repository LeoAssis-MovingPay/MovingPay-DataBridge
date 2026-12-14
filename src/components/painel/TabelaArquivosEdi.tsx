"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { ArquivoApi } from "@/lib/arquivos-api";
import type { Periodo } from "@/lib/periodo";
import { classificarArquivo, rotuloSituacao, type EstadoArquivo } from "@/lib/situacao-edi";
import { Pilula, type TomPainel } from "@/components/painel/ui";

const ESTADOS: { id: Exclude<EstadoArquivo, "vazio">; nome: string; tom: TomPainel }[] = [
  { id: "erro", nome: "Com erro", tom: "erro" },
  { id: "na_fila", nome: "Na fila", tom: "info" },
  { id: "pendente", nome: "Pendente", tom: "aviso" },
  { id: "concluido", nome: "Concluído", tom: "ok" },
];

type Visao = "tabela" | "agrupado";

function hora(valor: string | null) {
  if (!valor) return "—";
  const d = new Date(valor.includes("T") ? valor : `${valor.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return valor;
  return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function TabelaArquivosEdi({
  arquivos,
  periodo,
  customerId,
  situacaoInicial,
  reprocessarDisponivel,
}: {
  arquivos: ArquivoApi[];
  periodo: Periodo;
  customerId?: number;
  situacaoInicial?: string;
  reprocessarDisponivel: boolean;
}) {
  const router = useRouter();
  const comEstado = useMemo(() => arquivos.map((a) => ({ ...a, estado: classificarArquivo(a.processado, a.situacao) })), [arquivos]);
  const contagem = useMemo(() => {
    const c: Record<string, number> = { erro: 0, na_fila: 0, pendente: 0, concluido: 0 };
    for (const a of comEstado) if (a.estado in c) c[a.estado] += 1;
    return c;
  }, [comEstado]);

  const inicial = ESTADOS.some((e) => e.id === situacaoInicial) ? [situacaoInicial as EstadoArquivo] : [];
  const [filtro, setFiltro] = useState<EstadoArquivo[]>(inicial);
  const [busca, setBusca] = useState("");
  const [visao, setVisao] = useState<Visao>("tabela");
  const [selecionados, setSelecionados] = useState<Set<number>>(new Set());
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ tom: "ok" | "erro"; texto: string } | null>(null);

  const linhas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return comEstado.filter((a) => {
      if (filtro.length && !filtro.includes(a.estado)) return false;
      if (termo && !`${a.id} ${a.empresa ?? ""} ${a.arquivo} ${a.referencia}`.toLowerCase().includes(termo)) return false;
      return true;
    });
  }, [comEstado, filtro, busca]);

  const grupos = useMemo(() => {
    const m = new Map<string, typeof linhas>();
    for (const a of linhas) {
      const k = a.empresa ?? `#${a.customersId}`;
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return [...m.entries()].sort((x, y) => y[1].filter((a) => a.estado === "erro").length - x[1].filter((a) => a.estado === "erro").length);
  }, [linhas]);

  const errosVisiveis = linhas.filter((a) => a.estado === "erro").map((a) => a.id);

  function alternar(id: number) {
    setSelecionados((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function alternarFiltro(id: EstadoArquivo) {
    setFiltro((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));
  }

  async function reprocessar() {
    const ids = [...selecionados];
    if (!ids.length) return;
    if (!window.confirm(`Reprocessar ${ids.length} arquivo(s) EDI? Vai para PUT /api/v3/arquivos/reprocessar, igual ao Manager.`)) return;
    setEnviando(true);
    setResultado(null);
    try {
      const r = await fetch("/api/reprocessar-edi", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ de: periodo.de, ate: periodo.ate, customerId, ids }),
      });
      const j = (await r.json()) as { ok?: boolean; erro?: string; enviados?: number; falhas?: number };
      if (!r.ok || !j.ok) throw new Error(j.erro || `HTTP ${r.status}`);
      setResultado({ tom: j.falhas ? "erro" : "ok", texto: `${j.enviados ?? ids.length} enviado(s) para reprocessar${j.falhas ? `, ${j.falhas} falharam` : ""}.` });
      setSelecionados(new Set());
      router.refresh();
    } catch (e) {
      setResultado({ tom: "erro", texto: e instanceof Error ? e.message : String(e) });
    } finally {
      setEnviando(false);
    }
  }

  function linha(a: (typeof linhas)[number]) {
    const est = ESTADOS.find((e) => e.id === a.estado);
    const pctNum = a.estado === "concluido" ? 100 : Math.max(0, Math.min(100, Math.round(a.percent ?? 0)));
    return (
      <tr key={a.id} data-sel={selecionados.has(a.id) ? "sim" : "nao"}>
        <td>
          {a.estado === "erro" ? (
            <input type="checkbox" checked={selecionados.has(a.id)} onChange={() => alternar(a.id)} aria-label={`Selecionar ${a.arquivo}`} />
          ) : null}
        </td>
        <td className="pn-mono pn-mudo">{a.id}</td>
        <td>{a.empresa ?? `#${a.customersId}`}</td>
        <td className="pn-mono pn-quebra">{a.arquivo || a.referencia}</td>
        <td className="pn-mudo">{a.tipoEdi ?? "—"}</td>
        <td>
          {est ? (
            <span title={a.situacao ?? undefined}>
              <Pilula tom={est.tom}>{a.estado === "erro" ? rotuloSituacao(a.situacao) || est.nome : est.nome}</Pilula>
            </span>
          ) : (
            "—"
          )}
        </td>
        <td>
          <span className="pn-progresso">
            <span aria-hidden="true">
              <i data-tom={est?.tom ?? "neutro"} style={{ width: `${pctNum}%` }} />
            </span>
            <em>{pctNum}%</em>
          </span>
        </td>
        <td className="pn-mudo pn-nowrap">{hora(a.createdAt)}</td>
      </tr>
    );
  }

  const cabecalho = (
    <thead>
      <tr>
        <th scope="col" style={{ width: "4%" }}>
          {errosVisiveis.length ? (
            <input
              type="checkbox"
              aria-label="Selecionar todos com erro"
              checked={errosVisiveis.length > 0 && errosVisiveis.every((id) => selecionados.has(id))}
              onChange={(e) => setSelecionados(e.target.checked ? new Set(errosVisiveis) : new Set())}
            />
          ) : null}
        </th>
        <th scope="col" style={{ width: "7%" }}>Id</th>
        <th scope="col" style={{ width: "16%" }}>Subadquirente</th>
        <th scope="col" style={{ width: "27%" }}>Arquivo</th>
        <th scope="col" style={{ width: "9%" }}>Tipo</th>
        <th scope="col" style={{ width: "14%" }}>Situação</th>
        <th scope="col" style={{ width: "13%" }}>Processado</th>
        <th scope="col" style={{ width: "10%" }}>Recebido</th>
      </tr>
    </thead>
  );

  return (
    <div className="pn-arquivos">
      <div className="pn-filtros-linha">
        <span className="pn-meta">Situação</span>
        <button type="button" className="pn-chip" data-ativo={filtro.length === 0 ? "sim" : "nao"} onClick={() => setFiltro([])}>
          Todas <span>{comEstado.filter((a) => a.estado !== "vazio").length}</span>
        </button>
        {ESTADOS.map((e) => (
          <button key={e.id} type="button" className="pn-chip" data-ativo={filtro.includes(e.id) ? "sim" : "nao"} onClick={() => alternarFiltro(e.id)}>
            {e.nome} <span>{contagem[e.id]}</span>
          </button>
        ))}
        <label className="pn-busca">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Arquivo, empresa ou id" aria-label="Buscar arquivo" />
        </label>
        <div className="pn-seg" role="group" aria-label="Visualização">
          <button type="button" data-ativo={visao === "tabela" ? "sim" : "nao"} onClick={() => setVisao("tabela")}>
            Tabela
          </button>
          <button type="button" data-ativo={visao === "agrupado" ? "sim" : "nao"} onClick={() => setVisao("agrupado")}>
            Por subadquirente
          </button>
        </div>
      </div>

      {selecionados.size ? (
        <div className="pn-acao">
          <strong>{selecionados.size} selecionado(s)</strong>
          <button type="button" className="pn-botao pn-botao-primario" disabled={enviando} onClick={() => void reprocessar()}>
            {enviando ? "Enviando…" : "Reprocessar"}
          </button>
          <button type="button" className="pn-botao" onClick={() => setSelecionados(new Set())}>
            Limpar seleção
          </button>
          {!reprocessarDisponivel ? <span className="pn-acao-aviso">API sem certificado válido: o reprocessamento deve falhar até renovar.</span> : null}
        </div>
      ) : null}

      {resultado ? (
        <p className="pn-resultado" data-tom={resultado.tom} role="status">
          {resultado.texto}
        </p>
      ) : null}

      {linhas.length === 0 ? (
        <p className="pn-vazio">Nenhum arquivo com esse filtro.</p>
      ) : visao === "tabela" ? (
        <div className="pn-rolagem pn-tabela-caixa">
          <table className="pn-tabela">
            {cabecalho}
            <tbody>{linhas.map(linha)}</tbody>
          </table>
        </div>
      ) : (
        grupos.map(([nome, itens]) => (
          <details key={nome} className="pn-grupo" open={itens.some((a) => a.estado === "erro")}>
            <summary>
              <strong>{nome}</strong>
              <span className="pn-meta">
                {itens.length} arquivo(s)
                {itens.some((a) => a.estado === "erro") ? ` · ${itens.filter((a) => a.estado === "erro").length} com erro` : ""}
              </span>
            </summary>
            <div className="pn-rolagem pn-tabela-caixa">
              <table className="pn-tabela">
                {cabecalho}
                <tbody>{itens.map(linha)}</tbody>
              </table>
            </div>
          </details>
        ))
      )}
      <p className="pn-nota">
        Mostrando {linhas.length} de {comEstado.filter((a) => a.estado !== "vazio").length}. Só arquivos com erro podem ser selecionados para reprocessar.
      </p>
    </div>
  );
}
