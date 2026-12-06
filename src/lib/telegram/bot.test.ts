import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATEGORIAS_PADRAO } from "@/lib/dados/categorias-padrao";
import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";
import { CASOS_DO_BENCH } from "@/lib/llm/bench";
import type { InterpretadorLlm, ResultadoDoLlm } from "@/lib/llm/esquema";
import { LIMITES, lerComando, tratarAtualizacao } from "./bot";
import {
  AJUDA,
  AUDIO_DESLIGADO,
  AUDIO_GRANDE,
  AUDIO_NAO_ENTENDI,
  CODIGO_NAO_VALE,
  COMO_LIGAR,
  DESCARTADA,
  LIGAR_SO_NO_PRIVADO,
  NAO_E_SUA,
  RECUSADA,
  TENTATIVAS_DEMAIS,
} from "./mensagens";
import type {
  ApiDoTelegram,
  AtualizacaoDoTelegram,
  BancoDoBot,
  Botao,
  ContextoDoBot,
  LinhaDoBot,
  UsuarioDoTelegram,
} from "./tipos";

const catalogo: Catalogo = {
  categorias: CATEGORIAS_PADRAO.map(({ nome, tipo }, indice) => ({ id: `cat-${indice}`, nome, tipo })),
  contas: [
    { id: "conta-pix", nome: "Pix / débito", tipo: "conta" },
    { id: "conta-nubank", nome: "Nubank", tipo: "cartao" },
    { id: "conta-inter", nome: "Inter", tipo: "cartao" },
  ],
  regras: [],
};
const idDaCategoria = (nome: string) => catalogo.categorias.find((c) => c.nome === nome)!.id;

const ANA: UsuarioDoTelegram = { id: 101, is_bot: false, first_name: "Ana", last_name: "Souza", username: "ana" };
const ZE: UsuarioDoTelegram = { id: 202, is_bot: false, first_name: "Zé" };
const ESTRANHO: UsuarioDoTelegram = { id: 999, is_bot: false, first_name: "Estranho" };
const CHAT_DA_ANA = 101;
const GRUPO = -500;

/** O banco do bot em memória, com as mesmas regras das funções bot_* do Supabase. */
class BancoDeMentira implements BancoDoBot {
  codigos = new Map<string, string>(); // código → membro
  vinculos = new Map<number, string>(); // Telegram → membro
  previas = new Map<string, { telegramId: number; linhas: LinhaDoBot[] }>();
  lancamentos: (LinhaDoBot & { criadoPor: string })[] = [];
  contagens = new Map<string, number>();
  falharAoConfirmar = false;

  async permitir(chave: string, limite: number) {
    const contagem = (this.contagens.get(chave) ?? 0) + 1;
    this.contagens.set(chave, contagem);
    return contagem <= limite;
  }

  nomes = new Map<number, string>();

  async vincular(telegramId: number, nome: string, codigo: string) {
    const membro = this.codigos.get(codigo);
    if (!membro) return null;
    this.codigos.delete(codigo);
    this.vinculos.set(telegramId, membro);
    this.nomes.set(telegramId, nome);
    return membro === "membro-ana" ? "Ana" : "Zé";
  }

  async contexto(telegramId: number): Promise<ContextoDoBot | null> {
    const membro = this.vinculos.get(telegramId);
    return membro ? { membroId: membro, apelido: membro, catalogo } : null;
  }

  async guardarPrevia(telegramId: number, linhas: LinhaDoBot[]) {
    if (!this.vinculos.has(telegramId)) return null;
    const id = crypto.randomUUID();
    this.previas.set(id, { telegramId, linhas });
    return id;
  }

  async confirmar(telegramId: number, previaId: string) {
    if (this.falharAoConfirmar) throw new Error("O banco recusou o lançamento (código 23503).");
    const previa = this.previas.get(previaId);
    if (!previa || previa.telegramId !== telegramId) return 0;
    this.previas.delete(previaId);
    const criadoPor = this.vinculos.get(telegramId)!;
    this.lancamentos.push(...previa.linhas.map((linha) => ({ ...linha, criadoPor })));
    return previa.linhas.length;
  }

  async descartar(telegramId: number, previaId: string) {
    const previa = this.previas.get(previaId);
    if (!previa || previa.telegramId !== telegramId) return false;
    this.previas.delete(previaId);
    return true;
  }
}

interface Enviada {
  chatId: number;
  texto: string;
  responderA?: number;
  botoes?: Botao[][];
}

/** O Telegram de mentira: anota o que o bot mandou, editou e respondeu. */
class TelegramDeMentira implements ApiDoTelegram {
  enviadas: Enviada[] = [];
  editadas: { chatId: number; mensagemId: number; texto: string; botoes?: Botao[][] }[] = [];
  respostas: { id: string; texto?: string }[] = [];

  async enviar(chatId: number, texto: string, opcoes: { responderA?: number; botoes?: Botao[][] } = {}) {
    this.enviadas.push({ chatId, texto, ...opcoes });
  }
  async editar(chatId: number, mensagemId: number, texto: string, botoes?: Botao[][]) {
    this.editadas.push({ chatId, mensagemId, texto, botoes });
  }
  async responderBotao(id: string, texto?: string) {
    this.respostas.push({ id, texto });
  }
  get ultima(): Enviada {
    return this.enviadas.at(-1)!;
  }
}

let banco: BancoDeMentira;
let telegram: TelegramDeMentira;
let proximoId = 1;

// 2 de dezembro de 2026, às 10h em São Paulo
const AGORA = new Date("2026-12-02T13:00:00Z");

function deps() {
  return { banco, telegram, agora: () => AGORA, novoParcelamento: () => "parcelamento-1" };
}

async function mensagem(de: UsuarioDoTelegram, texto: string, chat: { id: number; type: "private" | "group" }) {
  const id = proximoId++;
  await tratarAtualizacao({ update_id: id, message: { message_id: id, from: de, chat, text: texto } }, deps());
  return id;
}

const noPrivado = (de: UsuarioDoTelegram, texto: string) => mensagem(de, texto, { id: de.id, type: "private" });
const noGrupo = (de: UsuarioDoTelegram, texto: string) => mensagem(de, texto, { id: GRUPO, type: "group" });

/** Aperta um botão da última mensagem do bot (a prévia). */
async function apertar(de: UsuarioDoTelegram, qual: "✅ Confirmar" | "✏️ Corrigir", enviada = telegram.ultima) {
  const botao = enviada.botoes!.flat().find((b) => b.texto === qual)!;
  const atualizacao: AtualizacaoDoTelegram = {
    update_id: proximoId++,
    callback_query: {
      id: `botao-${proximoId}`,
      from: de,
      message: { message_id: 7000, chat: { id: enviada.chatId, type: "private" }, text: enviada.texto },
      data: botao.dados,
    },
  };
  await tratarAtualizacao(atualizacao, deps());
}

async function ligar(usuario: UsuarioDoTelegram, membro: string) {
  banco.codigos.set("123456", membro);
  await noPrivado(usuario, "/vincular 123456");
}

beforeEach(() => {
  banco = new BancoDeMentira();
  telegram = new TelegramDeMentira();
});

describe("ligar o Telegram com o código do app", () => {
  it("/vincular com o código que vale liga o Telegram e dá as boas-vindas pelo apelido", async () => {
    banco.codigos.set("123456", "membro-ana");
    await noPrivado(ANA, "/vincular 123456");
    expect(telegram.ultima.texto).toMatch(/^Pronto, Ana!/);
    expect(banco.vinculos.get(ANA.id)).toBe("membro-ana");
    expect(banco.nomes.get(ANA.id)).toBe("Ana Souza (@ana)");
  });

  it("aceita o código com espaço, o nome do bot no comando e o /start do link", async () => {
    for (const texto of ["/vincular 123 456", "/vincular@DespesasBot 123456", "/start 123456"]) {
      banco = new BancoDeMentira();
      banco.codigos.set("123456", "membro-ana");
      await noPrivado(ANA, texto);
      expect(banco.vinculos.get(ANA.id), texto).toBe("membro-ana");
    }
  });

  it("código que não vale, ou que nem é código, não liga nada", async () => {
    banco.codigos.set("123456", "membro-ana");
    for (const texto of ["/vincular 654321", "/vincular", "/vincular abc", "/vincular 1234567"]) {
      await noPrivado(ANA, texto);
      expect(telegram.ultima.texto, texto).toBe(CODIGO_NAO_VALE);
    }
    expect(banco.vinculos.size).toBe(0);
  });

  it("no grupo, o /vincular não é aceito: o código ficaria à vista", async () => {
    banco.codigos.set("123456", "membro-ana");
    await noGrupo(ANA, "/vincular 123456");
    expect(telegram.ultima.texto).toBe(LIGAR_SO_NO_PRIVADO);
    expect(banco.vinculos.size).toBe(0);
    expect(banco.codigos.has("123456")).toBe(true);
  });

  it("tentativas demais de /vincular: o bot para de tentar, e nem o código certo passa", async () => {
    for (let vez = 0; vez < LIMITES.vincularPorPessoa.limite; vez++) await noPrivado(ESTRANHO, "/vincular 000000");
    banco.codigos.set("123456", "membro-ana");
    await noPrivado(ESTRANHO, "/vincular 123456");
    expect(telegram.ultima.texto).toBe(TENTATIVAS_DEMAIS);
    expect(banco.vinculos.size).toBe(0);
  });

  it("o limite de /vincular vale também para todo mundo junto (contas novas não passam)", async () => {
    for (let vez = 0; vez < LIMITES.vincularNoTotal.limite; vez++) {
      await noPrivado({ ...ESTRANHO, id: 5000 + vez }, "/vincular 000000");
    }
    banco.codigos.set("123456", "membro-ana");
    await noPrivado(ANA, "/vincular 123456");
    expect(telegram.ultima.texto).toBe(TENTATIVAS_DEMAIS);
  });
});

describe("quem não ligou o Telegram é ignorado", () => {
  it("no privado, só o /start responde, explicando como ligar", async () => {
    await noPrivado(ESTRANHO, "50 ifood");
    await noPrivado(ESTRANHO, "/ajuda");
    expect(telegram.enviadas).toEqual([]);
    await noPrivado(ESTRANHO, "/start");
    expect(telegram.enviadas).toEqual([{ chatId: ESTRANHO.id, texto: COMO_LIGAR }]);
  });

  it("no grupo, nada", async () => {
    await ligar(ANA, "membro-ana");
    telegram.enviadas = [];
    await noGrupo(ESTRANHO, "50 ifood");
    await noGrupo(ESTRANHO, "/start");
    expect(telegram.enviadas).toEqual([]);
    expect(banco.previas.size).toBe(0);
  });

  it("mensagem de bot, ou sem texto (foto, figurinha), nada", async () => {
    await ligar(ANA, "membro-ana");
    telegram.enviadas = [];
    await tratarAtualizacao(
      { update_id: 1, message: { message_id: 1, from: { ...ANA, is_bot: true }, chat: { id: 1, type: "private" }, text: "50 ifood" } },
      deps(),
    );
    await tratarAtualizacao({ update_id: 2, message: { message_id: 2, from: ANA, chat: { id: 1, type: "private" } } }, deps());
    await tratarAtualizacao({ update_id: 3 }, deps());
    expect(telegram.enviadas).toEqual([]);
  });
});

describe("lançar: a prévia, o ✅ e o ✏️", () => {
  beforeEach(async () => {
    await ligar(ANA, "membro-ana");
    await ligar(ZE, "membro-ze");
    telegram.enviadas = [];
  });

  it("50 ifood vira a prévia com ✅ Confirmar e ✏️ Corrigir, em resposta à mensagem", async () => {
    const mensagemId = await noPrivado(ANA, "50 ifood");
    const enviada = telegram.ultima;
    expect(enviada.chatId).toBe(CHAT_DA_ANA);
    expect(enviada.responderA).toBe(mensagemId);
    expect(enviada.texto).toBe("Lançar?\n💸 R$ 50,00 · Delivery e restaurantes\n📝 ifood\n📅 hoje");
    const [id] = [...banco.previas.keys()];
    expect(enviada.botoes).toEqual([
      [
        { texto: "✅ Confirmar", dados: `ok:${id}` },
        { texto: "✏️ Corrigir", dados: `fix:${id}` },
      ],
    ]);
    expect(banco.lancamentos).toEqual([]);
  });

  it("o ✅ grava em nome de quem mandou e troca a pergunta por \"Lançado\"", async () => {
    await noPrivado(ANA, "50 ifood");
    await apertar(ANA, "✅ Confirmar");
    expect(banco.lancamentos).toEqual([
      {
        tipo: "despesa",
        valor_centavos: 5000,
        data: "2026-12-02",
        descricao: "ifood",
        categoria_id: idDaCategoria("Delivery e restaurantes"),
        conta_id: null,
        pago_por: "membro-ana",
        tags: [],
        criadoPor: "membro-ana",
      },
    ]);
    expect(telegram.editadas).toEqual([
      {
        chatId: CHAT_DA_ANA,
        mensagemId: 7000,
        texto: "✅ Lançado\n💸 R$ 50,00 · Delivery e restaurantes\n📝 ifood\n📅 hoje",
        botoes: undefined,
      },
    ]);
    expect(telegram.respostas.at(-1)?.texto).toBe("Lançado ✅");
  });

  it("apertar ✅ de novo não grava em dobro", async () => {
    await noPrivado(ANA, "50 ifood");
    const previa = telegram.ultima;
    await apertar(ANA, "✅ Confirmar", previa);
    await apertar(ANA, "✅ Confirmar", previa);
    expect(banco.lancamentos).toHaveLength(1);
    expect(telegram.respostas.at(-1)?.texto).toBe(NAO_E_SUA);
  });

  it("só quem mandou confirma: o ✅ de outra pessoa não grava", async () => {
    await noGrupo(ANA, "50 ifood");
    await apertar(ZE, "✅ Confirmar");
    expect(banco.lancamentos).toEqual([]);
    expect(telegram.respostas.at(-1)?.texto).toBe(NAO_E_SUA);
    expect(telegram.editadas).toEqual([]);
  });

  it("o ✏️ descarta a prévia e pede de novo; o ✅ depois dele não grava nada", async () => {
    await noPrivado(ANA, "50 ifod");
    const previa = telegram.ultima;
    await apertar(ANA, "✏️ Corrigir", previa);
    expect(telegram.editadas.at(-1)?.texto).toBe(DESCARTADA);
    expect(banco.previas.size).toBe(0);
    await apertar(ANA, "✅ Confirmar", previa);
    expect(banco.lancamentos).toEqual([]);
  });

  it("o banco recusou: avisa, e nada muda na mensagem", async () => {
    await noPrivado(ANA, "50 ifood");
    banco.falharAoConfirmar = true;
    await apertar(ANA, "✅ Confirmar");
    expect(telegram.respostas.at(-1)?.texto).toBe(RECUSADA);
    expect(telegram.editadas).toEqual([]);
  });

  it("o mesmo jeito de escrever do app: data, conta, receita e tags", async () => {
    await noPrivado(ANA, "32,90 farmácia ontem pix");
    expect(telegram.ultima.texto).toBe("Lançar?\n💸 R$ 32,90 · Saúde\n📝 farmácia\n📅 ontem\n💳 Pix / débito");
    await noPrivado(ANA, "+3500 salário");
    expect(telegram.ultima.texto).toBe("Lançar?\n💰 Receita de R$ 3.500,00 · Salário\n📝 salário\n📅 hoje");
    await noPrivado(ANA, "120 restaurante #viagem-praia");
    expect(telegram.ultima.texto).toContain("🏷️ #viagem-praia");
    await apertar(ANA, "✅ Confirmar");
    expect(banco.lancamentos.at(-1)?.tags).toEqual(["viagem-praia"]);
  });

  it("a compra parcelada: a prévia diz as parcelas, e o ✅ grava uma por mês, ligadas", async () => {
    await noPrivado(ANA, "600 geladeira 10x nubank");
    expect(telegram.ultima.texto).toBe(
      "Lançar?\n💸 R$ 600,00 · Moradia\n🗓️ 10x de R$ 60,00\n📝 geladeira\n📅 hoje\n💳 Nubank",
    );
    await apertar(ANA, "✅ Confirmar");
    expect(banco.lancamentos).toHaveLength(10);
    expect(banco.lancamentos.map((l) => l.parcela_num)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(banco.lancamentos.map((l) => l.parcelamento_id))).toEqual(new Set(["parcelamento-1"]));
    expect(banco.lancamentos.reduce((soma, l) => soma + l.valor_centavos, 0)).toBe(60_000);
    expect(banco.lancamentos.map((l) => l.data).slice(0, 2)).toEqual(["2026-12-02", "2027-01-02"]);
    expect(telegram.editadas.at(-1)?.texto).toMatch(/^✅ Lançado, em 10 parcelas\n/);
  });

  it("os centavos que não dividem certo vão na primeira parcela, e a prévia diz", async () => {
    await noPrivado(ANA, "100 tênis 3x");
    expect(telegram.ultima.texto).toContain("🗓️ 3x: R$ 33,34 e 2x de R$ 33,33");
  });

  it("\"cartão\" com dois cartões: a prévia pergunta qual", async () => {
    await noPrivado(ANA, "50 ifood cartão");
    expect(telegram.ultima.texto).toContain("💳 Qual cartão? Nubank ou Inter");
  });

  it("no privado, sem valor ou com dois valores possíveis, o bot pergunta em vez de chutar", async () => {
    await noPrivado(ANA, "ifood");
    expect(telegram.ultima.texto).toBe("Faltou o valor. Por exemplo: 50 ifood");
    await noPrivado(ANA, "2 pizzas 80");
    expect(telegram.ultima.texto).toMatch(/^Qual é o valor: R\$ 2,00 ou R\$ 80,00\?/);
    await noPrivado(ANA, "+500 salário 3x");
    expect(telegram.ultima.texto).toBe("Receita não entra parcelada. Mande de novo sem as parcelas.");
    expect(banco.previas.size).toBe(0);
  });

  it("os comandos no privado mostram a ajuda", async () => {
    await noPrivado(ANA, "/ajuda");
    await noPrivado(ANA, "/start");
    expect(telegram.enviadas.map((e) => e.texto)).toEqual([AJUDA, AJUDA]);
  });
});

describe("no grupo da família", () => {
  beforeEach(async () => {
    await ligar(ANA, "membro-ana");
    telegram.enviadas = [];
  });

  it("conversa não vira lançamento: o bot só responde ao que parece um", async () => {
    for (const texto of ["bom dia", "chego em 10 minutos", "quem vai no mercado?", "/outrobot faz algo"]) {
      await noGrupo(ANA, texto);
    }
    expect(telegram.enviadas).toEqual([]);

    await noGrupo(ANA, "50 ifood");
    await noGrupo(ANA, "ifood 30");
    await noGrupo(ANA, "+3500 salário");
    await noGrupo(ANA, "R$ 12 pão");
    expect(telegram.enviadas.map((e) => e.texto.split("\n")[1])).toEqual([
      "💸 R$ 50,00 · Delivery e restaurantes",
      "💸 R$ 30,00 · Delivery e restaurantes",
      "💰 Receita de R$ 3.500,00 · Salário",
      "💸 R$ 12,00 · Mercado",
    ]);
    expect(telegram.enviadas.every((e) => e.chatId === GRUPO)).toBe(true);
  });
});

describe("o rate limit por chat", () => {
  it("passou do limite no minuto: o bot fica quieto, e nada é guardado", async () => {
    await ligar(ANA, "membro-ana");
    telegram.enviadas = [];
    for (let vez = 0; vez < LIMITES.porChat.limite + 5; vez++) await noPrivado(ANA, "50 ifood");
    expect(telegram.enviadas).toHaveLength(LIMITES.porChat.limite);
    expect(banco.previas.size).toBe(LIMITES.porChat.limite);
  });
});

describe("lerComando", () => {
  it.each([
    ["/vincular 123456", { comando: "vincular", resto: "123456" }],
    ["/Vincular@DespesasBot  123 456 ", { comando: "vincular", resto: "123 456" }],
    ["/start", { comando: "start", resto: "" }],
    ["50 ifood", null],
    ["/ 50", null],
  ])("%s", (texto, esperado) => {
    expect(lerComando(texto)).toEqual(esperado);
  });
});

describe("LLM de fallback para texto livre e áudio (Etapa 18)", () => {
  beforeEach(async () => {
    await ligar(ANA, "membro-ana");
    telegram.enviadas = [];
    telegram.editadas = [];
  });

  it("só entra quando o parser não entende: '50 ifood' nunca chama o LLM", async () => {
    const interpretarTexto = vi.fn<InterpretadorLlm["interpretarTexto"]>();
    const id = proximoId++;
    await tratarAtualizacao(
      { update_id: id, message: { message_id: id, from: ANA, chat: { id: ANA.id, type: "private" }, text: "50 ifood" } },
      { ...deps(), llm: { interpretarTexto } },
    );
    expect(interpretarTexto).not.toHaveBeenCalled();
    expect(telegram.ultima.texto).toContain("💸 R$ 50,00 · Delivery e restaurantes");
  });

  it("aceite da Etapa 18: 10 frases soltas viram 10 lançamentos corretos, e nenhum é gravado sem ✅", async () => {
    const dezFrases = CASOS_DO_BENCH.filter((c) => c.esperado !== null);
    expect(dezFrases).toHaveLength(10);

    const mapa = new Map<string, ResultadoDoLlm>(
      dezFrases.map((caso) => [
        caso.frase,
        {
          status: "lancamento",
          lancamento: {
            tipo: caso.esperado!.tipo,
            valorCentavos: caso.esperado!.valorCentavos,
            descricao: caso.frase.slice(0, 30),
            data: caso.esperado!.data,
            categoriaId: idDaCategoria(caso.esperado!.categoria),
            contaId: null,
            parcelas: 1,
            tags: [],
          },
        },
      ]),
    );
    const llm: InterpretadorLlm = {
      interpretarTexto: async (texto) => mapa.get(texto) ?? { status: "nao_entendi" },
    };

    const enviadas: Enviada[] = [];
    for (const caso of dezFrases) {
      const id = proximoId++;
      await tratarAtualizacao(
        {
          update_id: id,
          message: { message_id: id, from: ANA, chat: { id: ANA.id, type: "private" }, text: caso.frase },
        },
        { ...deps(), llm },
      );
      enviadas.push(telegram.ultima);
    }

    // Nenhum dos 10 foi gravado antes da confirmação ✅
    expect(banco.lancamentos).toEqual([]);
    expect(enviadas.every((e) => e.botoes?.[0].some((b) => b.texto === "✅ Confirmar"))).toBe(true);

    // Confirmando os 10, entram os 10 com tipo, valor, data e categoria certos
    for (const enviada of enviadas) {
      await apertar(ANA, "✅ Confirmar", enviada);
    }
    expect(banco.lancamentos).toHaveLength(10);
    for (let i = 0; i < dezFrases.length; i++) {
      const esperado = dezFrases[i].esperado!;
      expect(banco.lancamentos[i]).toMatchObject({
        tipo: esperado.tipo,
        valor_centavos: esperado.valorCentavos,
        data: esperado.data,
        categoria_id: idDaCategoria(esperado.categoria),
      });
    }
  });

  it("no grupo, conversa comum nunca chama o LLM; responder ao bot chama", async () => {
    const interpretarTexto = vi.fn<InterpretadorLlm["interpretarTexto"]>().mockResolvedValue({
      status: "lancamento",
      lancamento: {
        tipo: "despesa",
        valorCentavos: 8_990,
        descricao: "luz",
        data: "2026-12-01",
        categoriaId: idDaCategoria("Contas da casa"),
        contaId: "conta-pix",
        parcelas: 1,
        tags: [],
      },
    });
    const llm: InterpretadorLlm = { interpretarTexto };

    await tratarAtualizacao(
      {
        update_id: proximoId++,
        message: { message_id: proximoId, from: ANA, chat: { id: GRUPO, type: "group" }, text: "chego em 10 minutos" },
      },
      { ...deps(), llm },
    );
    expect(interpretarTexto).not.toHaveBeenCalled();
    expect(telegram.enviadas).toEqual([]);

    await tratarAtualizacao(
      {
        update_id: proximoId++,
        message: {
          message_id: proximoId,
          from: ANA,
          chat: { id: GRUPO, type: "group" },
          text: "paguei 89 e 90 de luz ontem no pix",
          reply_to_message: { from: { is_bot: true } },
        },
      },
      { ...deps(), llm },
    );
    expect(interpretarTexto).toHaveBeenCalledTimes(1);
    expect(telegram.ultima.texto).toContain("💸 R$ 89,90 · Contas da casa");
  });

  it("áudio no privado: baixa, transcreve, mostra transcrição na prévia e grava só após ✅", async () => {
    const baixarArquivo = vi.fn(async () => ({ dados: new Uint8Array([1, 2, 3]), mimeType: "audio/ogg" }));
    const telegramComDownload: ApiDoTelegram = {
      enviar: telegram.enviar.bind(telegram),
      editar: telegram.editar.bind(telegram),
      responderBotao: telegram.responderBotao.bind(telegram),
      baixarArquivo,
    };
    const llm: InterpretadorLlm = {
      transcreverAudio: async () => "paguei 89 e 90 de luz ontem no pix",
      interpretarTexto: async () => ({
        status: "lancamento",
        lancamento: {
          tipo: "despesa",
          valorCentavos: 8_990,
          descricao: "luz",
          data: "2026-12-01",
          categoriaId: idDaCategoria("Contas da casa"),
          contaId: "conta-pix",
          parcelas: 1,
          tags: [],
        },
      }),
    };

    const id = proximoId++;
    await tratarAtualizacao(
      {
        update_id: id,
        message: {
          message_id: id,
          from: ANA,
          chat: { id: ANA.id, type: "private" },
          voice: { file_id: "voz-1", duration: 5, file_size: 12_000, mime_type: "audio/ogg" },
        },
      },
      { ...deps(), telegram: telegramComDownload, llm },
    );

    expect(baixarArquivo).toHaveBeenCalledWith("voz-1", "audio/ogg");
    expect(telegram.ultima.texto).toContain('🎤 "paguei 89 e 90 de luz ontem no pix"');
    expect(telegram.ultima.texto).toContain("Lançar?\n💸 R$ 89,90 · Contas da casa");
    expect(banco.lancamentos).toEqual([]);

    await apertar(ANA, "✅ Confirmar");
    expect(banco.lancamentos).toHaveLength(1);
    expect(telegram.editadas.at(-1)?.texto).toBe(
      "✅ Lançado\n💸 R$ 89,90 · Contas da casa\n📝 luz\n📅 ontem\n💳 Pix / débito",
    );
  });

  it("áudio longo demais, IA desligada, transcrição vazia e áudio no grupo fora de resposta", async () => {
    const baixarArquivo = vi.fn(async () => ({ dados: new Uint8Array([1, 2]), mimeType: "audio/ogg" }));
    const telegramComDownload: ApiDoTelegram = {
      enviar: telegram.enviar.bind(telegram),
      editar: telegram.editar.bind(telegram),
      responderBotao: telegram.responderBotao.bind(telegram),
      baixarArquivo,
    };

    // Sem IA ligada no servidor
    await tratarAtualizacao(
      {
        update_id: proximoId++,
        message: {
          message_id: proximoId,
          from: ANA,
          chat: { id: ANA.id, type: "private" },
          voice: { file_id: "v1", duration: 5 },
        },
      },
      { ...deps(), telegram: telegramComDownload },
    );
    expect(telegram.ultima.texto).toBe(AUDIO_DESLIGADO);

    // Áudio > 60s é recusado antes de baixar
    const llmVazio: InterpretadorLlm = {
      interpretarTexto: async () => ({ status: "nao_entendi" }),
      transcreverAudio: async () => null,
    };
    await tratarAtualizacao(
      {
        update_id: proximoId++,
        message: {
          message_id: proximoId,
          from: ANA,
          chat: { id: ANA.id, type: "private" },
          voice: { file_id: "v2", duration: 75 },
        },
      },
      { ...deps(), telegram: telegramComDownload, llm: llmVazio },
    );
    expect(telegram.ultima.texto).toBe(AUDIO_GRANDE);
    expect(baixarArquivo).not.toHaveBeenCalled();

    // Transcrição vazia avisa que não entendeu
    await tratarAtualizacao(
      {
        update_id: proximoId++,
        message: {
          message_id: proximoId,
          from: ANA,
          chat: { id: ANA.id, type: "private" },
          voice: { file_id: "v3", duration: 4 },
        },
      },
      { ...deps(), telegram: telegramComDownload, llm: llmVazio },
    );
    expect(telegram.ultima.texto).toBe(AUDIO_NAO_ENTENDI);

    // No grupo, áudio que não responde ao bot é ignorado (não baixa nem chama IA)
    telegram.enviadas = [];
    baixarArquivo.mockClear();
    await tratarAtualizacao(
      {
        update_id: proximoId++,
        message: {
          message_id: proximoId,
          from: ANA,
          chat: { id: GRUPO, type: "group" },
          voice: { file_id: "v4", duration: 4 },
        },
      },
      { ...deps(), telegram: telegramComDownload, llm: llmVazio },
    );
    expect(baixarArquivo).not.toHaveBeenCalled();
    expect(telegram.enviadas).toEqual([]);
  });
});
