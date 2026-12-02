import { describe, expect, it, vi } from "vitest";
import { HEADER_DO_SEGREDO, configDoBot, receberWebhook, segredoConfere, type ConfigDoBot } from "./webhook";

const config: ConfigDoBot = {
  segredo: "segredo-do-webhook-de-teste",
  token: "123:token-de-teste",
  supabaseUrl: "http://127.0.0.1:54321",
  chaveSecreta: "chave-de-teste",
};

function chamada(corpo: unknown, segredo?: string): Request {
  return new Request("http://localhost/api/telegram", {
    method: "POST",
    headers: { "content-type": "application/json", ...(segredo !== undefined && { [HEADER_DO_SEGREDO]: segredo }) },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

const atualizacao = { update_id: 1, message: { message_id: 1, chat: { id: 1, type: "private" }, text: "50 ifood" } };

describe("o webhook do Telegram", () => {
  it("sem o segredo no header, ou com outro, 401 — e a mensagem nem é lida", async () => {
    for (const segredo of [undefined, "", "outro-segredo", `${config.segredo}x`, config.segredo.slice(1)]) {
      const tratar = vi.fn();
      const resposta = await receberWebhook(chamada(atualizacao, segredo), config, tratar);
      expect(resposta.status, String(segredo)).toBe(401);
      expect(tratar).not.toHaveBeenCalled();
    }
  });

  it("com o segredo certo, passa a atualização adiante e responde 200", async () => {
    const tratar = vi.fn(async () => {});
    const resposta = await receberWebhook(chamada(atualizacao, config.segredo), config, tratar);
    expect(resposta.status).toBe(200);
    expect(tratar).toHaveBeenCalledWith(atualizacao, config);
  });

  it("deu erro no meio: 200 mesmo assim (senão o Telegram manda de novo), e o log não leva dado", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const resposta = await receberWebhook(chamada(atualizacao, config.segredo), config, async () => {
      throw new Error("O banco recusou o lançamento (código 23503).");
    });
    expect(resposta.status).toBe(200);
    expect(log).toHaveBeenCalledWith("Bot do Telegram:", "O banco recusou o lançamento (código 23503).");
    log.mockRestore();
  });

  it("corpo que não é JSON: 400", async () => {
    const tratar = vi.fn();
    expect((await receberWebhook(chamada("{quebrado", config.segredo), config, tratar)).status).toBe(400);
    expect((await receberWebhook(chamada("null", config.segredo), config, tratar)).status).toBe(400);
    expect(tratar).not.toHaveBeenCalled();
  });

  it("bot sem configurar (falta alguma variável): 503, sem ler nada", async () => {
    const tratar = vi.fn();
    expect((await receberWebhook(chamada(atualizacao, config.segredo), null, tratar)).status).toBe(503);
    expect(tratar).not.toHaveBeenCalled();
  });
});

describe("configDoBot", () => {
  const ambiente = {
    TELEGRAM_WEBHOOK_SECRET: config.segredo,
    TELEGRAM_BOT_TOKEN: config.token,
    NEXT_PUBLIC_SUPABASE_URL: config.supabaseUrl,
    SUPABASE_SECRET_KEY: config.chaveSecreta,
  };

  it("lê as quatro variáveis do servidor", () => {
    expect(configDoBot(ambiente)).toEqual(config);
  });

  it.each(Object.keys(ambiente))("sem %s, o bot fica desligado", (variavel) => {
    expect(configDoBot({ ...ambiente, [variavel]: undefined })).toBeNull();
    expect(configDoBot({ ...ambiente, [variavel]: "  " })).toBeNull();
  });
});

describe("segredoConfere", () => {
  it("só o segredo exato", () => {
    expect(segredoConfere("abc", "abc")).toBe(true);
    expect(segredoConfere("abd", "abc")).toBe(false);
    expect(segredoConfere("ab", "abc")).toBe(false);
    expect(segredoConfere(null, "abc")).toBe(false);
  });
});
