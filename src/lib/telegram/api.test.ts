import { describe, expect, it } from "vitest";
import { apiDoTelegram } from "./api";

const TOKEN = "123456:token-de-teste";

function fetchDeMentira(status = 200) {
  const chamadas: { url: string; corpo: unknown }[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    return new Response("{}", { status });
  }) as unknown as typeof fetch;
  return { chamadas, buscar };
}

describe("a API do Telegram", () => {
  it("manda a mensagem em resposta à do usuário, com os botões", async () => {
    const { chamadas, buscar } = fetchDeMentira();
    await apiDoTelegram(TOKEN, buscar).enviar(10, "Lançar?", {
      responderA: 5,
      botoes: [[{ texto: "✅ Confirmar", dados: "ok:1" }]],
    });
    expect(chamadas).toEqual([
      {
        url: `https://api.telegram.org/bot${TOKEN}/sendMessage`,
        corpo: {
          chat_id: 10,
          text: "Lançar?",
          reply_parameters: { message_id: 5, allow_sending_without_reply: true },
          reply_markup: { inline_keyboard: [[{ text: "✅ Confirmar", callback_data: "ok:1" }]] },
        },
      },
    ]);
  });

  it("editar sem botões tira os botões; responder ao botão com ou sem texto", async () => {
    const { chamadas, buscar } = fetchDeMentira();
    const api = apiDoTelegram(TOKEN, buscar);
    await api.editar(10, 7, "✅ Lançado");
    await api.responderBotao("b1");
    await api.responderBotao("b2", "Lançado ✅");
    expect(chamadas.map((c) => [c.url.split("/").at(-1), c.corpo])).toEqual([
      ["editMessageText", { chat_id: 10, message_id: 7, text: "✅ Lançado" }],
      ["answerCallbackQuery", { callback_query_id: "b1" }],
      ["answerCallbackQuery", { callback_query_id: "b2", text: "Lançado ✅" }],
    ]);
  });

  it("o Telegram recusou: o erro diz o método e o código, nunca o token", async () => {
    const { buscar } = fetchDeMentira(403);
    const erro = await apiDoTelegram(TOKEN, buscar)
      .enviar(10, "oi")
      .catch((e: Error) => e);
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).toBe("O Telegram recusou o sendMessage (HTTP 403).");
    expect((erro as Error).message).not.toContain(TOKEN);
  });

  it("baixarArquivo busca o caminho via getFile, baixa os bytes e recusa caminho suspeito ou erro sem vazar o token", async () => {
    const buscar = (async (url: string) => {
      if (url.endsWith("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_path: "voice/audio.oga", file_size: 3 } }), {
          status: 200,
        });
      }
      return new Response(new Uint8Array([10, 20, 30]), { status: 200 });
    }) as unknown as typeof fetch;

    const baixado = await apiDoTelegram(TOKEN, buscar).baixarArquivo!("file-1", "audio/ogg");
    expect(baixado).toEqual({ dados: new Uint8Array([10, 20, 30]), mimeType: "audio/ogg" });

    // Caminho com ".." é recusado
    const suspeito = (async () =>
      new Response(JSON.stringify({ ok: true, result: { file_path: "../segredo", file_size: 3 } }), {
        status: 200,
      })) as unknown as typeof fetch;
    expect(await apiDoTelegram(TOKEN, suspeito).baixarArquivo!("file-2")).toBeNull();

    // Erro no download não vaza o token
    const falha = (async (url: string) => {
      if (url.endsWith("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_path: "voice/audio.oga", file_size: 3 } }), {
          status: 200,
        });
      }
      return new Response("erro", { status: 500 });
    }) as unknown as typeof fetch;
    const erro = await apiDoTelegram(TOKEN, falha)
      .baixarArquivo!("file-3")
      .catch((e: Error) => e);
    expect((erro as Error).message).toBe("O Telegram recusou o download do arquivo (HTTP 500).");
    expect((erro as Error).message).not.toContain(TOKEN);
  });
});
