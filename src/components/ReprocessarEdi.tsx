"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { n } from "@/lib/format";
import { ehDiaUnico, rotuloPeriodo, type Periodo } from "@/lib/periodo";

type Resposta = {
  ok?: boolean;
  enviados?: number;
  previstos?: number;
  falhas?: number;
  limiteAtingido?: boolean;
  amostras?: string[];
  erro?: string;
};

async function postReprocessar(body: {
  de: string;
  ate: string;
  customerId?: number;
  ids?: number[];
}): Promise<Resposta> {
  const res = await fetch("/api/reprocessar-edi", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as Resposta;
  if (!res.ok || !json.ok) throw new Error(json.erro || `HTTP ${res.status}`);
  return json;
}

export function ReprocessarEdi({
  periodo,
  customerId,
  previstos,
}: {
  periodo: Periodo;
  customerId?: number;
  previstos: number;
}) {
  const router = useRouter();
  const [ok, setOk] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const escopo = customerId ? `do sub #${customerId}` : "de todos os subs";
  const quando = ehDiaUnico(periodo) ? periodo.de : rotuloPeriodo(periodo);

  async function enviar() {
    if (previstos <= 0 || busy) return;
    const okConfirm = window.confirm(
      `Enviar ${n(previstos)} arquivo${previstos === 1 ? "" : "s"} EDI ${escopo} para PUT /api/v3/arquivos/reprocessar em ${quando}?`,
    );
    if (!okConfirm) return;

    setBusy(true);
    setOk(null);
    setErro(null);
    try {
      const r = await postReprocessar({ de: periodo.de, ate: periodo.ate, customerId });
      const extra = r.limiteAtingido ? " Limite de 3.000 por vez; rode de novo se sobrar." : "";
      const falhas = r.falhas ? ` ${n(r.falhas)} falharam.` : "";
      const amostra = r.amostras?.length ? ` ${r.amostras[0]}` : "";
      setOk(
        `${n(r.enviados ?? 0)} arquivo${(r.enviados ?? 0) === 1 ? "" : "s"} enviado${(r.enviados ?? 0) === 1 ? "" : "s"} para reprocessamento.${falhas}${extra}${amostra}`,
      );
      router.refresh();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="reprocessar">
      <div>
        <p>
          <strong>{n(previstos)}</strong> arquivo{previstos === 1 ? "" : "s"} EDI com erro {escopo} neste recorte.
        </p>
        <p>PUT /api/v3/arquivos/reprocessar {"{ id }"}, igual ao Manager. Se der 401, cole o Bearer daquela request em EDI_API_TOKEN.</p>
        {ok ? <p data-tom="ok">{ok}</p> : null}
        {erro ? <p data-tom="erro">{erro}</p> : null}
      </div>
      <button type="button" data-tom="erro" disabled={previstos <= 0 || busy} onClick={enviar}>
        {busy ? "Reprocessando…" : previstos <= 0 ? "Nenhum erro" : `Reprocessar ${n(previstos)}`}
      </button>
    </div>
  );
}

export function ReprocessarUm({ id, periodo }: { id: number; periodo: Periodo }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feito, setFeito] = useState(false);

  async function enviar() {
    if (!id || busy) return;
    if (!window.confirm(`Reenfileirar o arquivo #${id}?`)) return;
    setBusy(true);
    try {
      await postReprocessar({ de: periodo.de, ate: periodo.ate, ids: [id] });
      setFeito(true);
      router.refresh();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (feito) return <span className="muted">Na fila</span>;

  return (
    <button type="button" className="btn-linha" disabled={busy || !id} onClick={enviar}>
      {busy ? "…" : "Reprocessar"}
    </button>
  );
}
