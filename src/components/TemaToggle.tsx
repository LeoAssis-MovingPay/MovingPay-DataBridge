"use client";

import { useEffect, useState } from "react";

export type Tema = "escuro" | "claro";

const CHAVE = "databridge-tema";

function aplicar(tema: Tema) {
  document.documentElement.dataset.tema = tema;
}

export function TemaToggle() {
  const [tema, setTema] = useState<Tema>("escuro");

  useEffect(() => {
    const salvo = document.documentElement.dataset.tema;
    if (salvo === "claro" || salvo === "escuro") setTema(salvo);
  }, []);

  function alternar() {
    const proximo: Tema = tema === "escuro" ? "claro" : "escuro";
    setTema(proximo);
    aplicar(proximo);
    try {
      localStorage.setItem(CHAVE, proximo);
    } catch {
      /* ignore */
    }
  }

  const paraClaro = tema === "escuro";

  return (
    <button
      type="button"
      className="navbar-tema"
      onClick={alternar}
      aria-label={paraClaro ? "Usar tema claro" : "Usar tema escuro"}
      title={paraClaro ? "Claro" : "Escuro"}
    >
      {paraClaro ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M15.2 3.4A8.6 8.6 0 1 0 20.6 14 6.6 6.6 0 0 1 15.2 3.4Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  );
}
