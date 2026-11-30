/**
 * A entrada da demo: quem chega vê a tela de entrar e entra como visitante,
 * como na versão da família, que entra com e-mail e senha. Não é login — não há
 * conta nem senha: o navegador só guarda que a pessoa já passou pela entrada.
 */

export const CHAVE_VISITANTE = "gerenciador-de-despesas:visitante";

// Se o navegador não deixa gravar (modo privado, armazenamento cheio), vale
// para esta aba: ninguém fica preso na entrada.
let entrouNestaAba = false;

export function entrouComoVisitante(): boolean {
  try {
    return entrouNestaAba || window.localStorage.getItem(CHAVE_VISITANTE) === "sim";
  } catch {
    return entrouNestaAba;
  }
}

export function entrarComoVisitante(): void {
  entrouNestaAba = true;
  try {
    window.localStorage.setItem(CHAVE_VISITANTE, "sim");
  } catch {
    // Fica valendo só nesta aba
  }
}

/** Volta para a entrada. Os dados da família de exemplo continuam no navegador. */
export function sairComoVisitante(): void {
  entrouNestaAba = false;
  try {
    window.localStorage.removeItem(CHAVE_VISITANTE);
  } catch {
    // Nada guardado para apagar
  }
}
