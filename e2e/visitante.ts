import { CHAVE_VISITANTE } from "../src/lib/visitante";

export const ENDERECO_DA_DEMO = "http://127.0.0.1:3100";

/**
 * O navegador de quem já entrou como visitante: os testes da demo começam
 * dentro do app, e não na tela de entrar (essa tem o teste dela, que começa
 * com o navegador vazio).
 */
export function visitanteQueJaEntrou(origem = ENDERECO_DA_DEMO) {
  return {
    cookies: [],
    origins: [{ origin: origem, localStorage: [{ name: CHAVE_VISITANTE, value: "sim" }] }],
  };
}
