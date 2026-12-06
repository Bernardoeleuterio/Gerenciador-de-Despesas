import type { Lancamento, NovoLancamento, Repositorio, TipoLancamento } from "@/lib/dados";
import {
  EXEMPLOS_AUDIO_DEMO,
  criarInterpretadorDemo,
  type AudioSimuladoDemo,
} from "@/lib/llm/exemplos-demo";
import { resumir } from "@/lib/resumo";
import { tratarAtualizacao } from "./bot";
import { AJUDA } from "./mensagens";
import type { ApiDoTelegram, BancoDoBot, Botao, ContextoDoBot, LinhaDoBot, UsuarioDoTelegram } from "./tipos";

export { EXEMPLOS_AUDIO_DEMO };

/** As duas conversas do simulador: a privada com o bot e o grupo da família. */
export type TipoDeChatSimulado = "private" | "group";

export interface MensagemSimulada {
  id: number;
  chat: TipoDeChatSimulado;
  autor: "visitante" | "bot";
  texto: string;
  /** Botões inline da prévia (somem depois do ✅ ou do ✏️, como no Telegram). */
  botoes?: Botao[][];
  /** Id da mensagem a que o bot respondeu. */
  responderA?: number;
}

export interface EstadoDoSimulador {
  /** Todas as mensagens trocadas (privado e grupo), na ordem. */
  mensagens: MensagemSimulada[];
  /** O último aviso rápido de um botão apertado ("Lançado ✅", etc.), ou null. */
  aviso: string | null;
  /** Os lançamentos que o visitante já confirmou com ✅ nesta sessão do simulador. */
  lancados: Lancamento[];
}

export const BOAS_VINDAS_GRUPO =
  "Grupo da família simulado. Aqui eu só respondo ao que parece um lançamento — como 50 ifood ou ifood 30. Conversa comum eu ignoro.";

/** Frases prontas para o visitante experimentar o bot com um toque. */
export const EXEMPLOS_DO_BOT: Record<TipoDeChatSimulado, readonly string[]> = {
  private: [
    "50 ifood",
    "600 geladeira 10x cartão",
    "paguei 89 e 90 de luz ontem no pix",
    "gastei oitenta reais no mercado hoje",
  ],
  group: ["chego em 10 minutos", "50 ifood", "ifood 30", "+3500 salário"],
};

const VISITANTE_TELEGRAM: UsuarioDoTelegram = {
  id: 1,
  is_bot: false,
  first_name: "Visitante",
};

const ID_CHAT: Record<TipoDeChatSimulado, number> = {
  private: 1,
  group: -100,
};

function chatPorId(chatId: number): TipoDeChatSimulado {
  return chatId === ID_CHAT.group ? "group" : "private";
}

function paraNovoLancamento(linha: LinhaDoBot): NovoLancamento {
  return {
    tipo: linha.tipo,
    valorCentavos: linha.valor_centavos,
    data: linha.data,
    descricao: linha.descricao,
    categoriaId: linha.categoria_id,
    contaId: linha.conta_id,
    pagoPor: linha.pago_por,
    tags: linha.tags,
  };
}

export interface SimuladorDoBot {
  estado(): EstadoDoSimulador;
  enviar(texto: string, chat?: TipoDeChatSimulado): Promise<EstadoDoSimulador>;
  enviarAudio(audio: AudioSimuladoDemo, chat?: TipoDeChatSimulado): Promise<EstadoDoSimulador>;
  apertarBotao(mensagemId: number, dados: string, chat?: TipoDeChatSimulado): Promise<EstadoDoSimulador>;
}

/** Uma linha no resumo "Lançados pelo bot": compra parcelada entra junta, com o total. */
export interface ItemLancadoPeloBot {
  id: string;
  tipo: TipoLancamento;
  descricao: string;
  categoriaId: string;
  data: string;
  totalCentavos: number;
  parcelas: number;
  tags: string[];
}

/**
 * Agrupa as parcelas da mesma compra numa linha só, mantendo a ordem do mais
 * recente para o mais antigo. O total sai do `resumir()`.
 */
export function resumirLancadosPeloBot(lancados: readonly Lancamento[]): ItemLancadoPeloBot[] {
  const itens: ItemLancadoPeloBot[] = [];
  const grupos = new Map<string, Lancamento[]>();
  const listaOrdem: ({ tipo: "unico"; lancamento: Lancamento } | { tipo: "grupo"; id: string })[] = [];

  for (const lancamento of lancados) {
    const parcelamentoId = lancamento.parcela?.parcelamentoId;
    if (!parcelamentoId) {
      listaOrdem.push({ tipo: "unico", lancamento });
      continue;
    }
    const existente = grupos.get(parcelamentoId);
    if (existente) {
      existente.push(lancamento);
    } else {
      grupos.set(parcelamentoId, [lancamento]);
      listaOrdem.push({ tipo: "grupo", id: parcelamentoId });
    }
  }

  for (const entrada of listaOrdem) {
    if (entrada.tipo === "unico") {
      const l = entrada.lancamento;
      itens.push({
        id: l.id,
        tipo: l.tipo,
        descricao: l.descricao,
        categoriaId: l.categoriaId,
        data: l.data,
        totalCentavos: l.valorCentavos,
        parcelas: 1,
        tags: l.tags,
      });
      continue;
    }
    const parcelas = grupos.get(entrada.id)!;
    const primeira = parcelas.find((p) => p.parcela?.numero === 1) ?? parcelas[0];
    const resumo = resumir(parcelas);
    itens.push({
      id: entrada.id,
      tipo: primeira.tipo,
      descricao: primeira.descricao,
      categoriaId: primeira.categoriaId,
      data: primeira.data,
      totalCentavos: primeira.tipo === "receita" ? resumo.receitasCentavos : resumo.despesasCentavos,
      parcelas: primeira.parcela?.total ?? parcelas.length,
      tags: primeira.tags,
    });
  }

  return itens;
}

/**
 * O bot do Telegram rodando no navegador, na demo: usa o mesmo `tratarAtualizacao()`
 * do bot de verdade, mas grava no `Repositorio` (em memória / localStorage) em vez
 * do Supabase e mantém a conversa em memória, sem servidor nem chave.
 */
export function criarSimuladorDoBot(
  repo: Pick<
    Repositorio,
    "euMesmo" | "categorias" | "contas" | "regras" | "criarLancamento" | "criarParcelas"
  >,
  opcoes: { agora?: () => Date } = {},
): SimuladorDoBot {
  const agora = opcoes.agora ?? (() => new Date());
  let proximoId = 1;
  let mensagens: MensagemSimulada[] = [
    { id: proximoId++, chat: "private", autor: "bot", texto: AJUDA },
    { id: proximoId++, chat: "group", autor: "bot", texto: BOAS_VINDAS_GRUPO },
  ];
  let ultimoAviso: string | null = null;
  let lancados: Lancamento[] = [];

  const previas = new Map<string, LinhaDoBot[]>();
  const emConfirmacao = new Set<string>();
  const janelas = new Map<string, number[]>();
  const audiosEmMemoria = new Map<string, string>();
  const llmDemo = criarInterpretadorDemo();
  const llm = {
    interpretarTexto: llmDemo.interpretarTexto,
    async transcreverAudio(audio: { dados: Uint8Array; mimeType: string }): Promise<string | null> {
      const texto = new TextDecoder().decode(audio.dados).trim();
      return texto || null;
    },
  };

  const banco: BancoDoBot = {
    async permitir(chave, limite, janelaSegundos) {
      const instante = agora().getTime();
      const inicio = instante - janelaSegundos * 1_000;
      const recentes = (janelas.get(chave) ?? []).filter((tempo) => tempo > inicio);
      if (recentes.length >= limite) {
        janelas.set(chave, recentes);
        return false;
      }
      recentes.push(instante);
      janelas.set(chave, recentes);
      return true;
    },

    async vincular() {
      // No simulador, o Visitante já começa ligado para experimentar sem atrito
      const eu = await repo.euMesmo();
      return eu.apelido;
    },

    async contexto(telegramId): Promise<ContextoDoBot | null> {
      if (telegramId !== VISITANTE_TELEGRAM.id) return null;
      const [eu, categorias, contas, regras] = await Promise.all([
        repo.euMesmo(),
        repo.categorias(),
        repo.contas(),
        repo.regras(),
      ]);
      return {
        membroId: eu.id,
        apelido: eu.apelido,
        catalogo: { categorias, contas, regras },
      };
    },

    async guardarPrevia(telegramId, linhas) {
      if (telegramId !== VISITANTE_TELEGRAM.id) return null;
      const id = crypto.randomUUID();
      previas.set(id, linhas);
      return id;
    },

    async confirmar(telegramId, previaId) {
      if (telegramId !== VISITANTE_TELEGRAM.id) return 0;
      const linhas = previas.get(previaId);
      if (!linhas || emConfirmacao.has(previaId)) return 0;
      emConfirmacao.add(previaId);
      try {
        const criados =
          linhas.length === 1
            ? [await repo.criarLancamento(paraNovoLancamento(linhas[0]))]
            : await repo.criarParcelas(linhas.map(paraNovoLancamento));
        previas.delete(previaId);
        lancados = [...criados, ...lancados];
        return criados.length;
      } finally {
        emConfirmacao.delete(previaId);
      }
    },

    async descartar(telegramId, previaId) {
      if (telegramId !== VISITANTE_TELEGRAM.id) return false;
      return previas.delete(previaId);
    },
  };

  const telegram: ApiDoTelegram = {
    async enviar(chatId, texto, config) {
      mensagens = [
        ...mensagens,
        {
          id: proximoId++,
          chat: chatPorId(chatId),
          autor: "bot",
          texto,
          responderA: config?.responderA,
          botoes: config?.botoes,
        },
      ];
    },

    async editar(chatId, mensagemId, texto, botoes) {
      const chat = chatPorId(chatId);
      mensagens = mensagens.map((item) =>
        item.id === mensagemId && item.chat === chat ? { ...item, texto, botoes } : item,
      );
    },

    async responderBotao(_id, texto) {
      ultimoAviso = texto ?? null;
    },

    async baixarArquivo(fileId, mimePadrao = "audio/ogg") {
      const transcricao = audiosEmMemoria.get(fileId);
      if (!transcricao) return null;
      return { dados: new TextEncoder().encode(transcricao), mimeType: mimePadrao };
    },
  };

  function snapshot(): EstadoDoSimulador {
    return {
      mensagens: [...mensagens],
      aviso: ultimoAviso,
      lancados: [...lancados],
    };
  }

  return {
    estado: snapshot,

    async enviar(texto, chat = "private") {
      const limpo = texto.trim();
      if (!limpo) return snapshot();
      ultimoAviso = null;
      const id = proximoId++;
      mensagens = [...mensagens, { id, chat, autor: "visitante", texto: limpo }];
      await tratarAtualizacao(
        {
          update_id: id,
          message: {
            message_id: id,
            from: VISITANTE_TELEGRAM,
            chat: { id: ID_CHAT[chat], type: chat },
            text: limpo,
          },
        },
        { banco, telegram, llm, agora },
      );
      return snapshot();
    },

    async enviarAudio(audio, chat = "private") {
      ultimoAviso = null;
      const id = proximoId++;
      const fileId = `demo-audio-${id}`;
      audiosEmMemoria.set(fileId, audio.transcricao);
      mensagens = [...mensagens, { id, chat, autor: "visitante", texto: `🎤 Mensagem de voz (${audio.duracaoSegundos}s)` }];
      await tratarAtualizacao(
        {
          update_id: id,
          message: {
            message_id: id,
            from: VISITANTE_TELEGRAM,
            chat: { id: ID_CHAT[chat], type: chat },
            voice: { file_id: fileId, duration: audio.duracaoSegundos, mime_type: "audio/ogg" },
          },
        },
        { banco, telegram, llm, agora },
      );
      return snapshot();
    },

    async apertarBotao(mensagemId, dados, chat = "private") {
      const alvo = mensagens.find((item) => item.id === mensagemId && item.chat === chat);
      if (!alvo) return snapshot();
      ultimoAviso = null;
      const id = proximoId++;
      await tratarAtualizacao(
        {
          update_id: id,
          callback_query: {
            id: `cb-${id}`,
            from: VISITANTE_TELEGRAM,
            message: {
              message_id: alvo.id,
              chat: { id: ID_CHAT[chat], type: chat },
              text: alvo.texto,
            },
            data: dados,
          },
        },
        { banco, telegram, agora },
      );
      return snapshot();
    },
  };
}
