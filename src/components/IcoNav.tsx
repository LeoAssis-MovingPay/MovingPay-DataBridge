export type IcoNavId = "dashboard" | "subs" | "vendas" | "fontes" | "cliente" | "monitor" | "alerta" | "arquivos";

const PATH: Record<IcoNavId, string> = {
  dashboard: "M4 4.8h7.2V11H4zM12.8 4.8H20V8.4h-7.2zM12.8 10h7.2v9.2h-7.2zM4 12.6h7.2V19.2H4z",
  subs: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM16.5 10a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM4.2 19.2c.4-2.6 2.5-4.2 4.8-4.2s4.4 1.6 4.8 4.2M14 15.2c2.1.1 3.8 1.5 4.2 4",
  vendas: "M4 8.5h16v10.2H4zM4 8.5c0-1.3 3.6-2.4 8-2.4s8 1.1 8 2.4M8 13.4h3.2",
  fontes: "M5 6.2h14v3.2H5zM5 9.4h14V18H5zM8.4 12.6h7.2",
  arquivos: "M14 3.5H7a1.8 1.8 0 0 0-1.8 1.8v13.4A1.8 1.8 0 0 0 7 20.5h10a1.8 1.8 0 0 0 1.8-1.8V8.3zM14 3.5v4.8h4.8M8.8 13h6.4M8.8 16.4h4",
  alerta: "M6.5 16V11a5.5 5.5 0 0 1 11 0v5l1.5 2h-14zM10 20.2a2.1 2.1 0 0 0 4 0",
  monitor: "M3.5 12h3.8l2.6-7 4.2 14 2.6-7h3.8",
  cliente: "M12 11.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM5.2 19.2c.6-3 3-4.8 6.8-4.8s6.2 1.8 6.8 4.8",
};

export function IcoNav({ id }: { id: IcoNavId }) {
  return (
    <svg className="navbar-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATH[id]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
