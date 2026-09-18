"use client";

import type { Subadquirente } from "@/lib/subadquirentes";
import { SeletorBusca } from "@/components/SeletorBusca";

export function FiltrosEdi({
  dia,
  customerId,
  subadquirentes,
  destino = "/",
}: {
  dia: string;
  customerId?: number;
  subadquirentes?: Subadquirente[];
  destino?: string;
}) {
  function enviar(form: HTMLFormElement) {
    form.requestSubmit();
  }

  return (
    <form className="filtros" action={destino} method="get">
      <div className="filtros-barra">
        <label className="filtro">
          <span>Dia</span>
          <input type="date" name="data" defaultValue={dia} onChange={(e) => enviar(e.currentTarget.form!)} />
        </label>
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
    </form>
  );
}
