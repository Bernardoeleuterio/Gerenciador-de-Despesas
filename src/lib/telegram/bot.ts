import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido/datas";
import { montarPrevia, type Previa } from "@/lib/lancamento-rapido/previa";
import {
  MAXIMO_AUDIO_BYTES,
  MAXIMO_AUDIO_SEGUNDOS,
  previaDoLlm,
  type InterpretadorLlm,
} from "@/lib/llm/esquema";
import {
  AJUDA,
  AUDIO_DESLIGADO,
  AUDIO_GRANDE,
  AUDIO_NAO_ENTENDI,
  CODIGO_NAO_VALE,
  COMO_LIGAR,
  DESCARTADA,
  LIGAR_SO_NO_PRIVADO,
  LLM_INDISPONIVEL,
  NAO_E_SUA,
  PERGUNTA,
  RECUSADA,
  TENTATIVAS_DEMAIS,
  cabecalhoDoAudio,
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
  ContextoDoBot,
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
  /** Fallback para texto livre e transcrição de áudio, quando o parser não entende. */
  llm?: InterpretadorLlm;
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

/** Monta a prévia (parser primeiro, LLM só de fallback) e envia com ✅/✏️. */
async function processarTextoDeLancamento(
  texto: string,
  opcoes: {
    mensagem: MensagemDoTelegram;
    autor: UsuarioDoTelegram;
    contexto: ContextoDoBot;
    privado: boolean;
    podeUsarLlm: boolean;
    prefixo?: string;
    deps: DependenciasDoBot;
  },
): Promise<void> {
  const { mensagem, autor, contexto, privado, podeUsarLlm, prefixo = "", deps } = opcoes;
  const { banco, telegram, llm } = deps;
  const chat = mensagem.chat.id;
  const agora = deps.agora?.() ?? new Date();
  const hoje = hojeEmSaoPaulo(agora);

  // Parser primeiro: instantâneo, offline e grátis
  let previa: Previa = montarPrevia(texto, hoje, contexto.catalogo, {
    euId: contexto.membroId,
    contaPadraoId: null,
  });

  // No grupo, conversa não é lançamento — salvo se estiver respondendo ao bot
  if (!privado && !podeUsarLlm && !pareceLancamento(texto, previa)) return;

  if (previa.bloqueio !== null) {
    const cabeFallbackLlm =
      llm !== undefined &&
      podeUsarLlm &&
      (previa.bloqueio === "sem-valor" || previa.bloqueio === "valor-ambiguo");

    if (cabeFallbackLlm) {
      let resultadoLlm;
      try {
        resultadoLlm = await llm.interpretarTexto(texto, hoje, contexto.catalogo);
      } catch {
        await telegram.enviar(chat, `${prefixo}${LLM_INDISPONIVEL}`, { responderA: mensagem.message_id });
        return;
      }

      if (resultadoLlm.status === "lancamento") {
        previa = previaDoLlm(resultadoLlm.lancamento, contexto.membroId);
      } else {
        const resposta = resultadoLlm.motivo ?? textoDoBloqueio(previa.bloqueio, previa);
        if (resposta) await telegram.enviar(chat, `${prefixo}${resposta}`, { responderA: mensagem.message_id });
        return;
      }
    } else {
      const resposta = textoDoBloqueio(previa.bloqueio, previa);
      if (resposta) await telegram.enviar(chat, `${prefixo}${resposta}`, { responderA: mensagem.message_id });
      return;
    }
  }

  const linhas = linhasDaPrevia(previa, deps.novoParcelamento ?? (() => crypto.randomUUID()));
  const id = await banco.guardarPrevia(autor.id, linhas);
  if (!id) return; // o vínculo sumiu no meio do caminho
  await telegram.enviar(chat, `${prefixo}${PERGUNTA}\n${textoDaPrevia(previa, linhas, contexto.catalogo, hoje)}`, {
    responderA: mensagem.message_id,
    botoes: [
      [
        { texto: "✅ Confirmar", dados: `ok:${id}` },
        { texto: "✏️ Corrigir", dados: `fix:${id}` },
      ],
    ],
  });
}

async function tratarMensagem(mensagem: MensagemDoTelegram, deps: DependenciasDoBot): Promise<void> {
  const { banco, telegram, llm } = deps;
  const autor = mensagem.from;
  const texto = mensagem.text;
  const audio = mensagem.voice ?? mensagem.audio;
  if (!autor || autor.is_bot || (!texto && !audio)) return;
  const privado = mensagem.chat.type === "private";
  const chat = mensagem.chat.id;
  const comando = texto ? lerComando(texto) : null;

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

  const respondendoAoBot = mensagem.reply_to_message?.from?.is_bot === true;

  // Áudio no Telegram → transcrição → mesmo fluxo (parser primeiro, LLM de fallback, sempre com ✅)
  if (!texto && audio) {
    // No grupo, só processa áudio se estiver respondendo ao bot (conversa comum nunca sai do grupo)
    if (!privado && !respondendoAoBot) return;
    if (audio.duration > MAXIMO_AUDIO_SEGUNDOS || (audio.file_size ?? 0) > MAXIMO_AUDIO_BYTES) {
      await telegram.enviar(chat, AUDIO_GRANDE, { responderA: mensagem.message_id });
      return;
    }
    if (!llm?.transcreverAudio || !telegram.baixarArquivo) {
      await telegram.enviar(chat, AUDIO_DESLIGADO, { responderA: mensagem.message_id });
      return;
    }
    let transcricao: string | null = null;
    try {
      const baixado = await telegram.baixarArquivo(audio.file_id, audio.mime_type ?? "audio/ogg");
      if (!baixado) {
        await telegram.enviar(chat, AUDIO_GRANDE, { responderA: mensagem.message_id });
        return;
      }
      transcricao = await llm.transcreverAudio(baixado);
    } catch {
      await telegram.enviar(chat, LLM_INDISPONIVEL, { responderA: mensagem.message_id });
      return;
    }
    if (!transcricao) {
      await telegram.enviar(chat, AUDIO_NAO_ENTENDI, { responderA: mensagem.message_id });
      return;
    }
    await processarTextoDeLancamento(transcricao, {
      mensagem,
      autor,
      contexto,
      privado,
      podeUsarLlm: privado || respondendoAoBot,
      prefixo: cabecalhoDoAudio(transcricao),
      deps,
    });
    return;
  }

  await processarTextoDeLancamento(texto!, {
    mensagem,
    autor,
    contexto,
    privado,
    podeUsarLlm: privado || respondendoAoBot,
    deps,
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

  // O texto da prévia já está na mensagem do bot: o ✅ só troca o "Lançar?" (preservando eventual transcrição)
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
  const marcador = `${PERGUNTA}\n`;
  const indice = texto.indexOf(marcador);
  const corpo = indice >= 0 ? texto.slice(indice + marcador.length) : texto;
  await telegram.editar(chat, mensagem.message_id, lancado(corpo, gravados));
}
