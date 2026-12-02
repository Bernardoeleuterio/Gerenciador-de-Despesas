// Tags juntam lançamentos de categorias diferentes: os gastos de uma viagem
// (#viagem-praia), de uma reforma, de uma festa. Uma tag é uma palavra só,
// minúscula e sem acento, com hífen no lugar do espaço — do mesmo jeito no
// banco (o `check` da migração), na demo e na tela.

/** Quantas tags um lançamento pode ter. */
export const MAXIMO_DE_TAGS = 10;

/** O tamanho máximo de uma tag, sem o "#". */
export const TAMANHO_DA_TAG = 40;

/** Letras e números, com um hífen entre as partes: "viagem-praia", "natal-2026". */
export const FORMA_DA_TAG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Como a tag é guardada: "#Viagem Praia" → "viagem-praia"; "#São_João" →
 * "sao-joao". O que não é letra nem número vira hífen, sem hífen nas pontas
 * nem dois seguidos. Sem nada que sobre, vazia (não é tag). O tamanho, quem
 * confere é a validação: uma tag comprida demais é recusada, não cortada.
 */
export function normalizarTag(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * A tag que a tela propõe a partir do que foi digitado: normalizada e, se
 * passar do tamanho, cortada — o chip mostra como ela vai ficar.
 */
export function tagDoTexto(texto: string): string {
  return normalizarTag(texto).slice(0, TAMANHO_DA_TAG).replace(/-+$/, "");
}

/**
 * As tags de um texto livre — o campo da edição, onde se escreve "#viagem-praia
 * #ferias" ou "viagem-praia, ferias": separadas por espaço, vírgula ou "#",
 * sem repetir, na ordem em que aparecem, e no máximo dez.
 */
export function lerTags(texto: string): string[] {
  const tags = texto
    .split(/[\s,;#]+/)
    .map(tagDoTexto)
    .filter((tag) => tag.length > 0);
  return [...new Set(tags)].slice(0, MAXIMO_DE_TAGS);
}

/** "#viagem-praia #ferias": como as tags aparecem na tela e no campo da edição. */
export function escreverTags(tags: readonly string[]): string {
  return tags.map((tag) => `#${tag}`).join(" ");
}
