import type { BrowserContext } from "@playwright/test";
import { CHAVE_DEMO, familiaVazia } from "../src/lib/dados/demo";
import { CHAVE_RESUMO_FECHADO } from "../src/lib/fechamento";

/**
 * Faz a demo começar com a família vazia, em vez dos seis meses de exemplo:
 * os testes de lançamento e do mês contam com uma lista que só tem o que eles
 * lançaram. É como fica o navegador de quem já usava a demo antes do exemplo.
 *
 * Só grava se ainda não há nada guardado: recarregar a página ou abrir outra
 * aba não apaga o que o teste lançou.
 */
export async function comecarComAFamiliaVazia(contexto: BrowserContext) {
  await contexto.addInitScript(
    ([chave, estado]) => {
      if (window.localStorage.getItem(chave) === null) window.localStorage.setItem(chave, estado);
    },
    [CHAVE_DEMO, JSON.stringify(familiaVazia())] as const,
  );
  // O resumo do dia 1 fica fechado: estes testes rodam no dia de verdade, e
  // um gasto lançado no mês anterior o faria aparecer só na primeira semana
  await fecharOsResumos(contexto);
}

/** Como se alguém já tivesse fechado todos os resumos do dia 1 neste navegador. */
export async function fecharOsResumos(contexto: BrowserContext) {
  await contexto.addInitScript((chave) => {
    if (window.localStorage.getItem(chave) === null) window.localStorage.setItem(chave, "9999-12");
  }, CHAVE_RESUMO_FECHADO);
}
