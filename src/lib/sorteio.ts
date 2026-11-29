/**
 * Números pseudoaleatórios com semente (mulberry32): a mesma semente sorteia
 * sempre a mesma sequência. A demo usa para gerar a família de exemplo, e os
 * testes para sortear meses que se repetem igualzinho quando algo falha.
 */
export function sorteador(semente: number) {
  let estado = semente | 0;
  const proximo = () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const inteiro = (min: number, max: number) => min + Math.floor(proximo() * (max - min + 1));

  return {
    /** Inteiro entre `min` e `max`, os dois inclusive. */
    inteiro,
    /** Um item qualquer da lista (repetir um item aumenta a chance dele). */
    um: <T>(itens: readonly T[]): T => itens[Math.floor(proximo() * itens.length)],
    /** Verdadeiro com a chance pedida (0,3 = 30%). */
    chance: (probabilidade: number) => proximo() < probabilidade,
    /** Um id no formato de UUID v4, tirado da mesma sequência. */
    uuid: () => {
      const hex = Array.from({ length: 32 }, () => inteiro(0, 15).toString(16));
      hex[12] = "4"; // versão 4
      hex[16] = (8 + inteiro(0, 3)).toString(16); // variante RFC 4122
      const texto = hex.join("");
      return `${texto.slice(0, 8)}-${texto.slice(8, 12)}-${texto.slice(12, 16)}-${texto.slice(16, 20)}-${texto.slice(20)}`;
    },
  };
}

export type Sorteio = ReturnType<typeof sorteador>;

/** Um número a partir de um texto (FNV-1a): para derivar sementes, como a de cada mês. */
export function sementeDe(texto: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
