"use client";

import type { OpcaoFiltro } from "@/lib/vendas";
import type { Subadquirente } from "@/lib/subadquirentes";
import { SeletorBusca } from "@/components/SeletorBusca";

export function FiltrosVendas({
  dia,
  customerId,
  codigoAdquirente,
  bandeira,
  subadquirentes,
  adquirentes,
  bandeiras,
}: {
  dia: string;
  customerId?: number;
  codigoAdquirente?: string;
  bandeira?: string;
  subadquirentes: Subadquirente[];
  adquirentes: OpcaoFiltro[];
  bandeiras: OpcaoFiltro[];
}) {
  function enviar(form: HTMLFormElement) {
    form.requestSubmit();
  }

  return (
    <form className="filtros" action="/vendas" method="get">
      <label>
        Dia
        <input type="date" name="data" defaultValue={dia} onChange={(e) => enviar(e.currentTarget.form!)} />
      </label>
      <label>
        Subadquirente
        <SeletorBusca
          name="customer"
          valor={customerId ? String(customerId) : ""}
          opcoes={subadquirentes.map((s) => ({ id: String(s.id), nome: s.nome }))}
          onEscolheu={enviar}
        />
      </label>
      <label>
        Adquirente
        <SeletorBusca
          name="adquirente"
          valor={codigoAdquirente ?? ""}
          opcoes={adquirentes}
          onEscolheu={enviar}
        />
      </label>
      <label>
        Bandeira
        <SeletorBusca name="bandeira" valor={bandeira ?? ""} opcoes={bandeiras} onEscolheu={enviar} />
      </label>
    </form>
  );
}
