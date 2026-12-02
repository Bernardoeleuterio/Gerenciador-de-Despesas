import type { SupabaseClient } from "@supabase/supabase-js";
import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";
import type { BancoDoBot, ContextoDoBot, LinhaDoBot } from "./tipos";

/** O erro do banco, sem o que veio dentro: o log do servidor não guarda dado. */
function falhou(onde: string, erro: { code?: string }): Error {
  return new Error(`O banco recusou ${onde} (código ${erro.code ?? "desconhecido"}).`);
}

/**
 * O banco do bot na família: as funções bot_* do Supabase, chamadas com a
 * chave secreta (o webhook não tem a sessão de ninguém). Só elas: nenhuma
 * tabela é lida direto daqui, e cada função chega na família pelo vínculo do
 * usuário do Telegram.
 */
export class BancoDoBotSupabase implements BancoDoBot {
  constructor(private readonly cliente: SupabaseClient) {}

  async permitir(chave: string, limite: number, janelaSegundos: number): Promise<boolean> {
    const { data, error } = await this.cliente.rpc("bot_permitir", {
      p_chave: chave,
      p_limite: limite,
      p_janela_segundos: janelaSegundos,
    });
    if (error) throw falhou("o limite", error);
    return data === true;
  }

  async vincular(telegramId: number, nome: string, codigo: string): Promise<string | null> {
    const { data, error } = await this.cliente.rpc("bot_vincular", {
      p_telegram_id: telegramId,
      p_nome: nome,
      p_codigo: codigo,
    });
    if (error) throw falhou("o vínculo", error);
    return (data as string | null) ?? null;
  }

  async contexto(telegramId: number): Promise<ContextoDoBot | null> {
    const { data, error } = await this.cliente.rpc("bot_contexto", { p_telegram_id: telegramId });
    if (error) throw falhou("o contexto", error);
    if (!data) return null;
    const contexto = data as { membroId: string; apelido: string } & Catalogo;
    return {
      membroId: contexto.membroId,
      apelido: contexto.apelido,
      catalogo: { categorias: contexto.categorias, contas: contexto.contas, regras: contexto.regras },
    };
  }

  async guardarPrevia(telegramId: number, linhas: LinhaDoBot[]): Promise<string | null> {
    const { data, error } = await this.cliente.rpc("bot_guardar_previa", {
      p_telegram_id: telegramId,
      p_lancamentos: linhas,
    });
    if (error) throw falhou("a prévia", error);
    return (data as string | null) ?? null;
  }

  async confirmar(telegramId: number, previaId: string): Promise<number> {
    const { data, error } = await this.cliente.rpc("bot_confirmar", {
      p_telegram_id: telegramId,
      p_previa_id: previaId,
    });
    if (error) throw falhou("o lançamento", error);
    return Number(data);
  }

  async descartar(telegramId: number, previaId: string): Promise<boolean> {
    const { data, error } = await this.cliente.rpc("bot_descartar", {
      p_telegram_id: telegramId,
      p_previa_id: previaId,
    });
    if (error) throw falhou("o descarte", error);
    return data === true;
  }
}
