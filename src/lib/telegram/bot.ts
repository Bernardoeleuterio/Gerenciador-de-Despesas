import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido/datas";
import { montarPrevia } from "@/lib/lancamento-rapido/previa";
import {
  AJUDA,
  CODIGO_NAO_VALE,
  COMO_LIGAR,
  DESCARTADA,
  LIGAR_SO_NO_PRIVADO,
  NAO_E_SUA,
  PERGUNTA,
  RECUSADA,
  TENTATIVAS_DEMAIS,
  lancado,
  ligado,
  linhasDaPrevia,
  pareceLancamento,
  textoDaPrevia,
  textoDoBloqueio,
} from "./mensagens";
import type {
  ApiDoTelegram,
  AtualizacaoDoTelegram,
  BancoDoBot,
  BotaoApertado,
  MensagemDoTelegram,
  UsuarioDoTelegram,
} from "./tipos";

/** Os limites do bot: por chat, e para o /vincular (que adivinharia códigos, se deixasse). */
export const LIMITES = {
  /** Mensagens e botões por chat, por minuto: de sobra para uma família lançando. */
  porChat: { limite: 20, janelaSegundos: 60 },
  /** Tentativas de /vincular por pessoa, em 10 minutos. */
  vincularPorPessoa: { limite: 5, janelaSegundos: 600 },
  /**
   * Tentativas de /vincular de todo mundo junto, em 10 minutos: com contas
   * novas do Telegram, ninguém passa disso. 20 tentativas contra um milhão de
   * códigos, que vencem em 10 minutos.
   */
  vincularNoTotal: { limite: 20, janelaSegundos: 600 },
} as const;

export interface DependenciasDoBot {
  banco: BancoDoBot;
  telegram: ApiDoTelegram;
  /** O momento de agora (o "hoje" é o de São Paulo). */
  agora?: () => Date;
  /** O id de uma compra parcelada nova. */
  novoParcelamento?: () => string;
}

/**
 * O que o bot faz com cada atualização do Telegram. Quem não ligou o Telegram
 * é ignorado (só o /start e o /vincular respondem, e só na conversa com o bot).
 * Mensagem de quem ligou vira uma prévia com ✅ Confirmar e ✏️ Corrigir; o
 * lançamento só é gravado no ✅, em nome de quem mandou.
 */
export async function tratarAtualizacao(atualizacao: AtualizacaoDoTelegram, deps: DependenciasDoBot): Promise<void> {
  if (atualizacao.message) return tratarMensagem(atualizacao.message, deps);
  if (atualizacao.callback_query) return tratarBotao(atualizacao.callback_query, deps);
}

/** "/vincular@MeuBot 123 456" → { comando: "vincular", resto: "123 456" }. */
export function lerComando(texto: string): { comando: string; resto: string } | null {
  const achado = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(texto.trim());
  return achado ? { comando: achado[1].toLowerCase(), resto: (achado[2] ?? "").trim() } : null;
}

function nomeNoTelegram(usuario: UsuarioDoTelegram): string {
  const nome = [usuario.first_name, usuario.last_name].filter(Boolean).join(" ");
  return usuario.username ? `${nome} (@${usuario.username})` : nome;
}

async function tratarMensagem(mensagem: MensagemDoTelegram, deps: DependenciasDoBot): Promise<void> {
  const { banco, telegram } = deps;
  const autor = mensagem.from;
  const texto = mensagem.text;
  if (!autor || autor.is_bot || !texto) return;
  const privado = mensagem.chat.type === "private";
  const chat = mensagem.chat.id;
  const comando = lerComando(texto);

  // Ligar o Telegram: "/vincular 123456", ou "/start 123456" (o link do app)
  if (comando && (comando.comando === "vincular" || (comando.comando === "start" && comando.resto !== ""))) {
    if (!privado) {
      // No grupo, o código ficaria à vista de todos: nem tenta
      await telegram.enviar(chat, LIGAR_SO_NO_PRIVADO, { responderA: mensagem.message_id });
      return;
    }
    const porPessoa = await banco.permitir(
      `vincular:${autor.id}`,
      LIMITES.vincularPorPessoa.limite,
      LIMITES.vincularPorPessoa.janelaSegundos,
    );
    const noTotal =
      porPessoa &&
      (await banco.permitir("vincular", LIMITES.vincularNoTotal.limite, LIMITES.vincularNoTotal.janelaSegundos));
    if (!porPessoa || !noTotal) {
      await telegram.enviar(chat, TENTATIVAS_DEMAIS);
      return;
    }
    const codigo = comando.resto.replace(/\s/g, "");
    const apelido = /^\d{6}$/.test(codigo) ? await banco.vincular(autor.id, nomeNoTelegram(autor), codigo) : null;
    await telegram.enviar(chat, apelido ? ligado(apelido) : CODIGO_NAO_VALE);
    return;
  }

  const contexto = await banco.contexto(autor.id);
  if (!contexto) {
    // Quem não ligou o Telegram é ignorado. Só na conversa com o bot, e só no
    // /start (quem acabou de abrir o bot), ele explica como ligar.
    if (privado && comando?.comando === "start") await telegram.enviar(chat, COMO_LIGAR);
    return;
  }

  // Quem passa do limite do chat fica sem resposta até a janela virar
  if (!(await banco.permitir(`chat:${chat}`, LIMITES.porChat.limite, LIMITES.porChat.janelaSegundos))) return;

  if (comando) {
    // No grupo, comando de outro bot não é com este
    if (privado || ["start", "ajuda", "help"].includes(comando.comando)) await telegram.enviar(chat, AJUDA);
    return;
  }

  const agora = deps.agora?.() ?? new Date();
  const hoje = hojeEmSaoPaulo(agora);
  // Quem mandou é quem pagou; a conta é a que o texto disser (o bot não tem a "de sempre")
  const previa = montarPrevia(texto, hoje, contexto.catalogo, { euId: contexto.membroId, contaPadraoId: null });

  // No grupo, conversa não é lançamento: só responde ao que parece um
  if (!privado && !pareceLancamento(texto, previa)) return;

  if (previa.bloqueio !== null) {
    const resposta = textoDoBloqueio(previa.bloqueio, previa);
    if (resposta) await telegram.enviar(chat, resposta, { responderA: mensagem.message_id });
    return;
  }

  const linhas = linhasDaPrevia(previa, deps.novoParcelamento ?? (() => crypto.randomUUID()));
  const id = await banco.guardarPrevia(autor.id, linhas);
  if (!id) return; // o vínculo sumiu no meio do caminho
  await telegram.enviar(chat, `${PERGUNTA}\n${textoDaPrevia(previa, linhas, contexto.catalogo, hoje)}`, {
    responderA: mensagem.message_id,
    botoes: [
      [
        { texto: "✅ Confirmar", dados: `ok:${id}` },
        { texto: "✏️ Corrigir", dados: `fix:${id}` },
      ],
    ],
  });
}

const BOTAO = /^(ok|fix):([0-9a-f-]{36})$/;

async function tratarBotao(botao: BotaoApertado, deps: DependenciasDoBot): Promise<void> {
  const { banco, telegram } = deps;
  const achado = BOTAO.exec(botao.data ?? "");
  const mensagem = botao.message;
  if (!achado || !mensagem) {
    await telegram.responderBotao(botao.id);
    return;
  }
  const [, acao, previaId] = achado;
  const chat = mensagem.chat.id;

  if (!(await banco.permitir(`chat:${chat}`, LIMITES.porChat.limite, LIMITES.porChat.janelaSegundos))) {
    await telegram.responderBotao(botao.id, TENTATIVAS_DEMAIS);
    return;
  }

  if (acao === "fix") {
    const descartou = await banco.descartar(botao.from.id, previaId);
    if (!descartou) {
      await telegram.responderBotao(botao.id, NAO_E_SUA);
      return;
    }
    await telegram.responderBotao(botao.id);
    await telegram.editar(chat, mensagem.message_id, DESCARTADA);
    return;
  }

  // O texto da prévia já está na mensagem do bot: o ✅ só troca o "Lançar?"
  let gravados: number;
  try {
    gravados = await banco.confirmar(botao.from.id, previaId);
  } catch {
    await telegram.responderBotao(botao.id, RECUSADA);
    return;
  }
  if (gravados === 0) {
    await telegram.responderBotao(botao.id, NAO_E_SUA);
    return;
  }
  await telegram.responderBotao(botao.id, "Lançado ✅");
  const texto = mensagem.text ?? "";
  const semPergunta = texto.startsWith(`${PERGUNTA}\n`) ? texto.slice(PERGUNTA.length + 1) : texto;
  await telegram.editar(chat, mensagem.message_id, lancado(semPergunta, gravados));
}
