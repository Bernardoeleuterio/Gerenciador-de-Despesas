import { describe, expect, it } from "vitest";
import { MENSAGEM_DA_FALHA, motivoDaFalha } from "./entrada";

describe("o que a tela de entrar diz quando o login falha", () => {
  it("senha errada e e-mail sem conta dão a mesma mensagem: a tela não conta quem tem conta", () => {
    expect(motivoDaFalha({ code: "invalid_credentials", status: 400 })).toBe("credenciais");
    expect(MENSAGEM_DA_FALHA.credenciais).toBe("E-mail ou senha não conferem.");
  });

  it("login criado sem confirmar o e-mail: o admin precisa ativar", () => {
    expect(motivoDaFalha({ code: "email_not_confirmed", status: 400 })).toBe("nao_confirmado");
  });

  it("tentativas demais: pede para esperar", () => {
    expect(motivoDaFalha({ status: 429 })).toBe("muitas_tentativas");
    expect(motivoDaFalha({ code: "over_request_rate_limit", status: 429 })).toBe("muitas_tentativas");
  });

  it("sem internet ou com o Supabase fora do ar: pede para tentar de novo", () => {
    expect(motivoDaFalha({ status: 0 })).toBe("indisponivel");
    expect(motivoDaFalha({ code: "unexpected_failure", status: 500 })).toBe("indisponivel");
    expect(motivoDaFalha({})).toBe("indisponivel");
  });
});
