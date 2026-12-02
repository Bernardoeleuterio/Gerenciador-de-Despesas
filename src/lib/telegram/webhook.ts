import { timingSafeEqual } from "node:crypto";
import type { AtualizacaoDoTelegram } from "./tipos";

/** O header em que o Telegram manda o segredo combinado no setWebhook. */
export const HEADER_DO_SEGREDO = "x-telegram-bot-api-secret-token";

/** O segredo do header confere? Comparação em tempo constante, para não vazar pelo relógio. */
export function segredoConfere(recebido: string | null, esperado: string): boolean {
  if (!recebido) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** O que o webhook precisa do ambiente. Sem algum, o bot está desligado. */
export interface ConfigDoBot {
  segredo: string;
  token: string;
  supabaseUrl: string;
  chaveSecreta: string;
}

/**
 * As variáveis do bot, só do servidor (nenhuma com NEXT_PUBLIC_): o token do
 * Telegram, o segredo do webhook e a chave secreta do Supabase. Null se
 * faltar alguma — o bot ainda não foi configurado.
 */
export function configDoBot(ambiente: Record<string, string | undefined>): ConfigDoBot | null {
  const config = {
    segredo: ambiente.TELEGRAM_WEBHOOK_SECRET ?? "",
    token: ambiente.TELEGRAM_BOT_TOKEN ?? "",
    supabaseUrl: ambiente.NEXT_PUBLIC_SUPABASE_URL ?? "",
    chaveSecreta: ambiente.SUPABASE_SECRET_KEY ?? "",
  };
  return Object.values(config).every((valor) => valor.trim() !== "") ? config : null;
}

/**
 * A porta do webhook: confere o segredo antes de ler qualquer coisa, e só
 * então passa a atualização adiante. Responde 200 ao Telegram mesmo quando
 * algo falha no meio — senão ele manda a mesma mensagem de novo, várias vezes.
 */
export async function receberWebhook(
  request: Request,
  config: ConfigDoBot | null,
  tratar: (atualizacao: AtualizacaoDoTelegram, config: ConfigDoBot) => Promise<void>,
): Promise<Response> {
  if (!config) return new Response(null, { status: 503 });
  if (!segredoConfere(request.headers.get(HEADER_DO_SEGREDO), config.segredo)) {
    return new Response(null, { status: 401 });
  }

  let atualizacao: AtualizacaoDoTelegram;
  try {
    atualizacao = (await request.json()) as AtualizacaoDoTelegram;
  } catch {
    return new Response(null, { status: 400 });
  }
  if (typeof atualizacao !== "object" || atualizacao === null) return new Response(null, { status: 400 });

  try {
    await tratar(atualizacao, config);
  } catch (erro) {
    // Só a mensagem do erro, que nunca leva dado nem o token (ver api.ts e banco.ts)
    console.error("Bot do Telegram:", erro instanceof Error ? erro.message : "erro desconhecido");
  }
  return new Response(null, { status: 200 });
}
