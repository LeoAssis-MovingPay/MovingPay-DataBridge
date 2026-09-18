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
      <label>
        Dia
        <input type="date" name="data" defaultValue={dia} onChange={(e) => enviar(e.currentTarget.form!)} />
      </label>
      {subadquirentes ? (
        <label>
          Subadquirente
          <SeletorBusca
            name="customer"
            valor={customerId ? String(customerId) : ""}
            opcoes={subadquirentes.map((s) => ({ id: String(s.id), nome: s.nome }))}
            onEscolheu={enviar}
          />
        </label>
      ) : null}
    </form>
  );
}
