"use client";

import type { Subadquirente } from "@/lib/subadquirentes";
import type { Periodo } from "@/lib/periodo";
import { AtalhosPeriodo, FiltroPeriodo } from "@/components/FiltroPeriodo";
import { SeletorBusca } from "@/components/SeletorBusca";

export function FiltrosEdi({
  periodo,
  customerId,
  subadquirentes,
  destino = "/",
}: {
  periodo: Periodo;
  customerId?: number;
  subadquirentes?: Subadquirente[];
  destino?: string;
}) {
  function enviar(form: HTMLFormElement) {
    form.requestSubmit();
  }

  return (
    // A chave sincroniza os campos com a URL depois de navegar.
    <form key={`${periodo.de}:${periodo.ate}`} className="filtros" action={destino} method="get">
      <div className="filtros-barra">
        <FiltroPeriodo periodo={periodo} onMudou={enviar} />
        {subadquirentes ? (
          <div className="filtro">
            <span>Sub</span>
            <SeletorBusca
              name="customer"
              valor={customerId ? String(customerId) : ""}
              opcoes={subadquirentes.map((s) => ({ id: String(s.id), nome: s.nome }))}
              onEscolheu={enviar}
            />
          </div>
        ) : null}
      </div>
      <AtalhosPeriodo periodo={periodo} destino={destino} extra={{ customer: customerId }} />
    </form>
  );
}
