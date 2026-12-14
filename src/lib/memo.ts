import { registrar } from "@/lib/registro";

type Entrada<T> = { valor: T; em: number };

type Opcoes = {
  /** Nome no log quando o cálculo demora. */
  nome?: string;
  /** Até quanto tempo depois de vencer ainda entrega o valor antigo enquanto recalcula (padrão: 10× o ttl). */
  velhoMs?: number;
};

const LENTO_MS = 3000;

/**
 * Cache em memória compartilhado entre todos os acessos:
 * - dentro do `ttl`, devolve na hora;
 * - vencido (até `velhoMs`), devolve o valor antigo na hora e recalcula em segundo plano;
 * - vários acessos ao mesmo tempo esperam o MESMO cálculo, não disparam um cada.
 */
export function memoTtl<A extends unknown[], T>(
  ttlMs: number,
  chave: (...args: A) => string,
  fn: (...args: A) => Promise<T>,
  opcoes: Opcoes = {},
): ((...args: A) => Promise<T>) & { invalidar: () => void } {
  const bag = new Map<string, Entrada<T>>();
  const emAndamento = new Map<string, Promise<T>>();
  const velhoMs = opcoes.velhoMs ?? ttlMs * 10;

  function calcular(k: string, args: A): Promise<T> {
    const atual = emAndamento.get(k);
    if (atual) return atual;
    const inicio = performance.now();
    const p = fn(...args)
      .then((valor) => {
        bag.set(k, { valor, em: Date.now() });
        const ms = performance.now() - inicio;
        if (opcoes.nome && ms > LENTO_MS) registrar("aviso", "painel", `${opcoes.nome} demorou para montar (${k})`, ms);
        return valor;
      })
      .finally(() => emAndamento.delete(k));
    emAndamento.set(k, p);
    return p;
  }

  const wrapped = (async (...args: A) => {
    const k = chave(...args);
    const hit = bag.get(k);
    const idade = hit ? Date.now() - hit.em : Infinity;
    if (hit && idade < ttlMs) return hit.valor;
    if (hit && idade < ttlMs + velhoMs) {
      calcular(k, args).catch(() => undefined);
      return hit.valor;
    }
    return calcular(k, args);
  }) as ((...args: A) => Promise<T>) & { invalidar: () => void };

  wrapped.invalidar = () => bag.clear();
  return wrapped;
}
