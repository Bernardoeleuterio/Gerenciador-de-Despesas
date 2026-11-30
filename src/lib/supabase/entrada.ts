/**
 * O login da família é com e-mail e senha, e só o admin cria contas (o
 * cadastro do Supabase Auth fica desligado). Aqui, o que a tela diz quando
 * o login não dá certo.
 */

export type FalhaNaEntrada = "credenciais" | "nao_confirmado" | "muitas_tentativas" | "indisponivel";

export const MENSAGEM_DA_FALHA: Record<FalhaNaEntrada, string> = {
  // Sem dizer qual dos dois: a tela não conta quem tem conta
  credenciais: "E-mail ou senha não conferem.",
  nao_confirmado: "Esse login ainda não está ativo. Fale com o admin da família.",
  muitas_tentativas: "Muitas tentativas seguidas. Espere um pouco e tente de novo.",
  indisponivel: "Não deu para entrar agora. Confira a internet e tente de novo.",
};

/** O erro do Supabase Auth, no motivo que a tela explica. */
export function motivoDaFalha(erro: { code?: string; status?: number }): FalhaNaEntrada {
  if (erro.code === "invalid_credentials") return "credenciais";
  if (erro.code === "email_not_confirmed") return "nao_confirmado";
  if (erro.status === 429 || erro.code === "over_request_rate_limit") return "muitas_tentativas";
  return "indisponivel";
}
