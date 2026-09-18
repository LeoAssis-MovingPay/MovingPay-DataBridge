import Link from "next/link";

export type ItemAlerta = {
  href: string;
  titulo: string;
  detalhe: string;
  marca?: string;
  tom?: "falha" | "atencao";
};

function curto(nome: string) {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return nome;
  if (partes[0].length <= 3 && partes[1]) return `${partes[0]} ${partes[1]}`;
  return partes[0];
}

export function AlertaDia({ titulo, itens }: { titulo: string; itens: ItemAlerta[] }) {
  if (itens.length === 0) return null;
  const visiveis = itens.slice(0, 12);
  const resto = itens.length - visiveis.length;

  return (
    <section className="alerta-dia" aria-label={titulo}>
      <p className="alerta-dia-titulo">
        <strong>{itens.length}</strong> {titulo}
      </p>
      <ul>
        {visiveis.map((item) => (
          <li key={item.href}>
            <Link href={item.href} title={`${item.titulo} · ${item.detalhe}`}>
              <span>{curto(item.titulo)}</span>
              <em className="badge" data-status={item.tom ?? "atencao"}>
                {item.marca || item.detalhe}
              </em>
            </Link>
          </li>
        ))}
        {resto > 0 ? (
          <li>
            <span className="alerta-dia-mais">+{resto}</span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
