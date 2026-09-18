type Entrada<T> = { valor: T; expira: number };

export function memoTtl<A extends unknown[], T>(
  ttlMs: number,
  chave: (...args: A) => string,
  fn: (...args: A) => Promise<T>,
): ((...args: A) => Promise<T>) & { invalidar: () => void } {
  const bag = new Map<string, Entrada<T>>();

  const wrapped = (async (...args: A) => {
    const k = chave(...args);
    const hit = bag.get(k);
    if (hit && hit.expira > Date.now()) return hit.valor;
    const valor = await fn(...args);
    bag.set(k, { valor, expira: Date.now() + ttlMs });
    return valor;
  }) as ((...args: A) => Promise<T>) & { invalidar: () => void };

  wrapped.invalidar = () => bag.clear();
  return wrapped;
}
