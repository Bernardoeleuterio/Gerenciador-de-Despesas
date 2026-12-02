import type { ApiDoTelegram, Botao } from "./tipos";

type Fetch = typeof fetch;

function teclado(botoes: Botao[][]) {
  return { inline_keyboard: botoes.map((linha) => linha.map((b) => ({ text: b.texto, callback_data: b.dados }))) };
}

/**
 * A API de bots do Telegram (https://core.telegram.org/bots/api). O token vai
 * no endereço, como o Telegram pede: por isso nenhum erro daqui leva o
 * endereço junto — só o método e o código da resposta.
 */
export function apiDoTelegram(token: string, buscar: Fetch = fetch): ApiDoTelegram {
  async function chamar(metodo: string, corpo: Record<string, unknown>): Promise<void> {
    const resposta = await buscar(`https://api.telegram.org/bot${token}/${metodo}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    if (!resposta.ok) throw new Error(`O Telegram recusou o ${metodo} (HTTP ${resposta.status}).`);
  }

  return {
    enviar: (chatId, texto, opcoes = {}) =>
      chamar("sendMessage", {
        chat_id: chatId,
        text: texto,
        ...(opcoes.responderA && {
          reply_parameters: { message_id: opcoes.responderA, allow_sending_without_reply: true },
        }),
        ...(opcoes.botoes && { reply_markup: teclado(opcoes.botoes) }),
      }),
    editar: (chatId, mensagemId, texto, botoes) =>
      chamar("editMessageText", {
        chat_id: chatId,
        message_id: mensagemId,
        text: texto,
        ...(botoes && { reply_markup: teclado(botoes) }),
      }),
    responderBotao: (id, texto) =>
      chamar("answerCallbackQuery", { callback_query_id: id, ...(texto && { text: texto }) }),
  };
}
