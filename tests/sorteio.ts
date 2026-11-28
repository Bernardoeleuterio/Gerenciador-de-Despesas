/**
 * Números pseudoaleatórios com semente (mulberry32): o mesmo teste sorteia
 * sempre o mesmo mês, e uma falha se repete igualzinho.
 */
export function sorteador(semente: number) {
  let estado = semente;
  const proximo = () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    /** Inteiro entre `min` e `max`, os dois inclusive. */
    inteiro: (min: number, max: number) => min + Math.floor(proximo() * (max - min + 1)),
    /** Um item qualquer da lista (repetir um item aumenta a chance dele). */
    um: <T>(itens: readonly T[]) => itens[Math.floor(proximo() * itens.length)],
  };
}
