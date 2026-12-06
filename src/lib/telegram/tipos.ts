import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";

// O pedaço da API do Telegram que o bot usa. Os nomes dos campos são os do
// Telegram (https://core.telegram.org/bots/api#update), em snake_case.

export interface UsuarioDoTelegram {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
}

export interface ChatDoTelegram {
  id: number;
  /** "private" é a conversa com o bot; "group" e "supergroup", o grupo da família. */
  type: "private" | "group" | "supergroup" | "channel";
}

export interface AudioDoTelegram {
  file_id: string;
  duration: number;
  file_size?: number;
  mime_type?: string;
}

export interface MensagemDoTelegram {
  message_id: number;
  from?: UsuarioDoTelegram;
  chat: ChatDoTelegram;
  text?: string;
  voice?: AudioDoTelegram;
  audio?: AudioDoTelegram;
  reply_to_message?: { from?: { is_bot?: boolean } };
}

export interface BotaoApertado {
  id: string;
  from: UsuarioDoTelegram;
  /** A mensagem do bot onde estava o botão (o texto é o da prévia). */
  message?: Pick<MensagemDoTelegram, "message_id" | "chat" | "text">;
  /** O que o bot pôs no botão: "ok:<prévia>" ou "fix:<prévia>". */
  data?: string;
}

/** O que chega no webhook: uma mensagem nova ou um botão apertado (o resto, o bot ignora). */
export interface AtualizacaoDoTelegram {
  update_id: number;
  message?: MensagemDoTelegram;
  callback_query?: BotaoApertado;
}

export interface Botao {
  texto: string;
  /** Até 64 bytes: volta no `data` do botão apertado. */
  dados: string;
}

/** O que o bot faz no Telegram. */
export interface ApiDoTelegram {
  enviar(chatId: number, texto: string, opcoes?: { responderA?: number; botoes?: Botao[][] }): Promise<void>;
  /** Troca o texto de uma mensagem do bot; sem `botoes`, os botões somem. */
  editar(chatId: number, mensagemId: number, texto: string, botoes?: Botao[][]): Promise<void>;
  /** O aviso rápido que aparece em cima do chat quando se aperta um botão. */
  responderBotao(id: string, texto?: string): Promise<void>;
  /** Baixa um arquivo (áudio/voz) do Telegram pelo file_id; null se passar do limite. */
  baixarArquivo?(fileId: string, mimePadrao?: string): Promise<{ dados: Uint8Array; mimeType: string } | null>;
}

/** Quem é, no app, o usuário do Telegram — e o que o parser precisa saber da família dele. */
export interface ContextoDoBot {
  membroId: string;
  apelido: string;
  catalogo: Catalogo;
}

/** Um lançamento pronto para gravar, com as colunas do banco: o que fica na prévia. */
export interface LinhaDoBot {
  tipo: "despesa" | "receita";
  valor_centavos: number;
  data: string;
  descricao: string;
  categoria_id: string;
  conta_id: string | null;
  pago_por: string | null;
  tags: string[];
  parcelamento_id?: string;
  parcela_num?: number;
  parcela_total?: number;
}

/**
 * O que o bot faz no banco. Tudo parte do usuário do Telegram: a família vem
 * do vínculo, nunca de fora. (Na família, as funções bot_* do Supabase.)
 */
export interface BancoDoBot {
  /** Conta mais uma da `chave` e diz se ainda cabe no `limite` da janela. */
  permitir(chave: string, limite: number, janelaSegundos: number): Promise<boolean>;
  /** Liga o Telegram ao membro do código; devolve o apelido, ou null se o código não vale. */
  vincular(telegramId: number, nome: string, codigo: string): Promise<string | null>;
  /** Null se o Telegram não está ligado a ninguém. */
  contexto(telegramId: number): Promise<ContextoDoBot | null>;
  /** Guarda a prévia e devolve o id dela (null se o Telegram não está ligado). */
  guardarPrevia(telegramId: number, linhas: LinhaDoBot[]): Promise<string | null>;
  /** Grava a prévia; devolve quantos lançamentos gravou (0: não existe, venceu ou não é dele). */
  confirmar(telegramId: number, previaId: string): Promise<number>;
  /** Descarta a prévia sem gravar; diz se ela existia. */
  descartar(telegramId: number, previaId: string): Promise<boolean>;
}
