import { ACQUIRERS } from "@/lib/acquirers";
import type { ChegadaAdquirente, Estado } from "@/lib/edi";

function vazio(): Record<Estado, number> {
  return { concluido: 0, processando: 0, aguardando: 0, erro: 0 };
}

function item(
  codigo: string,
  parcial: {
    total?: number;
    porEstado?: Partial<Record<Estado, number>>;
    clientes?: number;
    ultimaChegada?: string | null;
    situacoes?: string[];
  },
): ChegadaAdquirente {
  const acquirer = ACQUIRERS.find((a) => a.codigo === codigo);
  if (!acquirer) throw new Error(`Adquirente ${codigo} ausente no catalogo`);

  return {
    acquirer,
    total: parcial.total ?? 0,
    porEstado: { ...vazio(), ...parcial.porEstado },
    clientes: parcial.clientes ?? 0,
    ultimaChegada: parcial.ultimaChegada ?? null,
    situacoes: parcial.situacoes ?? [],
  };
}

/** Cenario ilustrativo para o front enquanto o tunel do MySQL nao esta no ar. */
export function chegadasDemo(dia: string): ChegadaAdquirente[] {
  const hora = (h: string) => `${dia} ${h}:00`;

  const preenchidos: ChegadaAdquirente[] = [
    item("5", {
      total: 14,
      porEstado: { concluido: 14 },
      clientes: 6,
      ultimaChegada: hora("08:12"),
      situacoes: ["concluido"],
    }),
    item("17", {
      total: 8,
      porEstado: { concluido: 7, processando: 1 },
      clientes: 3,
      ultimaChegada: hora("09:41"),
      situacoes: ["concluido", "na_fila"],
    }),
    item("18", {
      total: 11,
      porEstado: { concluido: 9, erro: 2 },
      clientes: 4,
      ultimaChegada: hora("07:55"),
      situacoes: ["concluido", "file_empty"],
    }),
    item("19", {
      total: 5,
      porEstado: { concluido: 5 },
      clientes: 2,
      ultimaChegada: hora("06:20"),
      situacoes: ["concluido"],
    }),
    item("20", {
      total: 3,
      porEstado: { aguardando: 3 },
      clientes: 1,
      ultimaChegada: hora("10:03"),
      situacoes: ["pendente"],
    }),
    item("25", {
      total: 6,
      porEstado: { concluido: 6 },
      clientes: 2,
      ultimaChegada: hora("08:48"),
      situacoes: ["concluido"],
    }),
    item("26", {
      total: 2,
      porEstado: { erro: 2 },
      clientes: 1,
      ultimaChegada: hora("05:17"),
      situacoes: ["file_not_found"],
    }),
  ];

  const porCodigo = new Map(preenchidos.map((c) => [c.acquirer.codigo, c]));

  return ACQUIRERS.map(
    (acquirer) =>
      porCodigo.get(acquirer.codigo) ?? {
        acquirer,
        total: 0,
        porEstado: vazio(),
        clientes: 0,
        ultimaChegada: null,
        situacoes: [],
      },
  );
}
