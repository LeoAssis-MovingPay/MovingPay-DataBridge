export function PaginaCarregando() {
  return (
    <main className="pagina esqueleto" aria-busy="true" aria-label="Carregando">
      <div className="esqueleto-linha" />
      <div className="esqueleto-kpis">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="esqueleto-bloco" />
    </main>
  );
}
