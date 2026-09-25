"use client";

import type { OpcaoFiltro } from "@/lib/vendas";
import type { Periodo } from "@/lib/periodo";
import type { Subadquirente } from "@/lib/subadquirentes";
import { AtalhosPeriodo, FiltroPeriodo } from "@/components/FiltroPeriodo";
import { SeletorBusca } from "@/components/SeletorBusca";

export function FiltrosVendas({
  periodo,
  customerId,
  codigoAdquirente,
  bandeira,
  subadquirentes,
  adquirentes,
  bandeiras,
}: {
  periodo: Periodo;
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
    <form key={`${periodo.de}:${periodo.ate}`} className="filtros" action="/vendas" method="get">
      <div className="filtros-barra">
        <FiltroPeriodo periodo={periodo} onMudou={enviar} />
        <div className="filtro">
          <span>Sub</span>
          <SeletorBusca
            name="customer"
            valor={customerId ? String(customerId) : ""}
            opcoes={subadquirentes.map((s) => ({ id: String(s.id), nome: s.nome }))}
            onEscolheu={enviar}
          />
        </div>
        <div className="filtro">
          <span>Adq</span>
          <SeletorBusca
            name="adquirente"
            valor={codigoAdquirente ?? ""}
            opcoes={adquirentes}
            onEscolheu={enviar}
          />
        </div>
        <div className="filtro">
          <span>Bandeira</span>
          <SeletorBusca name="bandeira" valor={bandeira ?? ""} opcoes={bandeiras} onEscolheu={enviar} />
        </div>
      </div>
      <AtalhosPeriodo
        periodo={periodo}
        destino="/vendas"
        extra={{ customer: customerId, adquirente: codigoAdquirente, bandeira }}
      />
    </form>
  );
}
