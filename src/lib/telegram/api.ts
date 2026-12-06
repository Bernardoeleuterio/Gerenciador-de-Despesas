import { MAXIMO_AUDIO_BYTES } from "@/lib/llm/esquema";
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
  async function chamar(metodo: string, corpo: Record<string, unknown>): Promise<Response> {
    const resposta = await buscar(`https://api.telegram.org/bot${token}/${metodo}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    if (!resposta.ok) throw new Error(`O Telegram recusou o ${metodo} (HTTP ${resposta.status}).`);
    return resposta;
  }

  return {
    enviar: async (chatId, texto, opcoes = {}) => {
      await chamar("sendMessage", {
        chat_id: chatId,
        text: texto,
        ...(opcoes.responderA && {
          reply_parameters: { message_id: opcoes.responderA, allow_sending_without_reply: true },
        }),
        ...(opcoes.botoes && { reply_markup: teclado(opcoes.botoes) }),
      });
    },
    editar: async (chatId, mensagemId, texto, botoes) => {
      await chamar("editMessageText", {
        chat_id: chatId,
        message_id: mensagemId,
        text: texto,
        ...(botoes && { reply_markup: teclado(botoes) }),
      });
    },
    responderBotao: async (id, texto) => {
      await chamar("answerCallbackQuery", { callback_query_id: id, ...(texto && { text: texto }) });
    },
    baixarArquivo: async (fileId, mimePadrao = "audio/ogg") => {
      const info = (await (await chamar("getFile", { file_id: fileId })).json()) as {
        ok?: boolean;
        result?: { file_path?: string; file_size?: number };
      };
      const caminho = info.result?.file_path;
      const tamanho = info.result?.file_size ?? 0;
      if (!caminho || caminho.includes("..") || tamanho > MAXIMO_AUDIO_BYTES) return null;

      const arquivo = await buscar(`https://api.telegram.org/file/bot${token}/${caminho}`);
      if (!arquivo.ok) throw new Error(`O Telegram recusou o download do arquivo (HTTP ${arquivo.status}).`);
      const dados = new Uint8Array(await arquivo.arrayBuffer());
      if (dados.byteLength === 0 || dados.byteLength > MAXIMO_AUDIO_BYTES) return null;
      return { dados, mimeType: mimePadrao };
    },
  };
}
