import { createClient } from "@supabase/supabase-js";
import { configDoGemini, interpretadorGemini } from "@/lib/llm/gemini";
import { MODO } from "@/lib/modo";
import { apiDoTelegram } from "@/lib/telegram/api";
import { BancoDoBotSupabase } from "@/lib/telegram/banco";
import { tratarAtualizacao } from "@/lib/telegram/bot";
import { configDoBot, receberWebhook } from "@/lib/telegram/webhook";

/**
 * O webhook do bot do Telegram (só no modo família). O Telegram chama esta
 * rota a cada mensagem, com o segredo combinado no header; sem ele, nada é
 * lido. A chave secreta do Supabase só existe aqui, no servidor, e só chama as
 * funções bot_* do banco. Se GEMINI_API_KEY estiver configurada, o bot também
 * entende texto livre (quando o parser falha) e áudio.
 */
export async function POST(request: Request): Promise<Response> {
  // A demo não tem backend nem bot: a rota nem existe para ela
  if (MODO === "demo") return new Response(null, { status: 404 });

  return receberWebhook(request, configDoBot(process.env), async (atualizacao, config) => {
    const supabase = createClient(config.supabaseUrl, config.chaveSecreta, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const gemini = configDoGemini(process.env);
    await tratarAtualizacao(atualizacao, {
      banco: new BancoDoBotSupabase(supabase),
      telegram: apiDoTelegram(config.token),
      ...(gemini && { llm: interpretadorGemini(gemini) }),
    });
  });
}
