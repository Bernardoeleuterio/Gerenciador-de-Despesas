import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RepositorioSupabase } from "@/lib/dados/supabase";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido/datas";
import { mesDe } from "@/lib/meses";
import { BancoDoBotSupabase } from "@/lib/telegram/banco";
import { tratarAtualizacao } from "@/lib/telegram/bot";
import type { ApiDoTelegram, Botao, UsuarioDoTelegram } from "@/lib/telegram/tipos";
import { novaPessoa, supabaseLocal } from "./local";

/**
 * O bot do Telegram de ponta a ponta, contra o Supabase de verdade: o código
 * gerado no app (com o login da pessoa), o /vincular, a prévia e o ✅ pelas
 * funções bot_* com a chave secreta — como a rota do webhook faz —, e o
 * lançamento chegando no app pelo tempo real. Só o Telegram é de mentira.
 */
const local = supabaseLocal();

const pausa = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

async function esperarAte(condicao: () => boolean, ms = 15_000): Promise<void> {
  const limite = Date.now() + ms;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`Passaram ${ms} ms e não aconteceu.`);
    await pausa(25);
  }
}

class TelegramDeMentira implements ApiDoTelegram {
  enviadas: { chatId: number; texto: string; botoes?: Botao[][] }[] = [];
  respostas: (string | undefined)[] = [];
  async enviar(chatId: number, texto: string, opcoes: { botoes?: Botao[][] } = {}) {
    this.enviadas.push({ chatId, texto, botoes: opcoes.botoes });
  }
  async editar() {}
  async responderBotao(_id: string, texto?: string) {
    this.respostas.push(texto);
  }
  get ultima() {
    return this.enviadas.at(-1)!;
  }
}

/** Um id de Telegram que não se repete entre os testes (o rate limit fica no banco). */
const novoTelegram = (nome: string): UsuarioDoTelegram => ({
  id: 1_000_000 + Math.floor(Math.random() * 1_000_000_000),
  is_bot: false,
  first_name: nome,
});

describe.runIf(local)("bot do Telegram (Supabase local)", () => {
  const ana = novaPessoa("ana-telegram");
  const ze = novaPessoa("ze-telegram");
  const familias: string[] = [];
  const clientes: SupabaseClient[] = [];
  let daAna: RepositorioSupabase;
  let doZe: RepositorioSupabase;
  let banco: BancoDoBotSupabase;
  let telegram: TelegramDeMentira;
  let proximo = 1;

  const deps = () => ({ banco, telegram });

  async function mandar(de: UsuarioDoTelegram, texto: string) {
    const id = proximo++;
    await tratarAtualizacao(
      { update_id: id, message: { message_id: id, from: de, chat: { id: de.id, type: "private" }, text: texto } },
      deps(),
    );
  }

  async function apertar(de: UsuarioDoTelegram, qual: "ok" | "fix") {
    const enviada = telegram.ultima;
    const botao = enviada.botoes!.flat().find((b) => b.dados.startsWith(`${qual}:`))!;
    await tratarAtualizacao(
      {
        update_id: proximo++,
        callback_query: {
          id: `botao-${proximo}`,
          from: de,
          message: { message_id: 1, chat: { id: enviada.chatId, type: "private" }, text: enviada.texto },
          data: botao.dados,
        },
      },
      deps(),
    );
  }

  async function ligar(repo: RepositorioSupabase, telegramDaPessoa: UsuarioDoTelegram) {
    const { codigo } = await repo.gerarCodigoTelegram();
    await mandar(telegramDaPessoa, `/vincular ${codigo}`);
  }

  beforeAll(async () => {
    const familia = await local!.novaFamilia("Família Telegram");
    const outra = await local!.novaFamilia("Outra Família");
    familias.push(familia, outra);
    await local!.convidar(familia, ana.email, "Ana", "admin");
    await local!.convidar(outra, ze.email, "Zé", "admin");
    for (const pessoa of [ana, ze]) await local!.criarConta(pessoa);
    for (const pessoa of [ana, ze]) clientes.push(await local!.entrar(pessoa));
    [daAna, doZe] = clientes.map((cliente) => new RepositorioSupabase(cliente));
    banco = new BancoDoBotSupabase(local!.admin);
  }, 60_000);

  afterAll(async () => {
    for (const cliente of clientes) await cliente.removeAllChannels();
    for (const familia of familias) await local!.apagarFamilia(familia);
  });

  it("o código gerado no app liga o Telegram; a família vê quem ligou, e a outra não", async () => {
    telegram = new TelegramDeMentira();
    const tg = novoTelegram("Ana");
    await ligar(daAna, tg);
    expect(telegram.ultima.texto).toMatch(/^Pronto, Ana!/);

    const eu = await daAna.euMesmo();
    expect(await daAna.vinculosTelegram()).toEqual([expect.objectContaining({ membroId: eu.id, nome: "Ana" })]);
    expect(await doZe.vinculosTelegram()).toEqual([]);

    // O Zé não desliga o Telegram da Ana; ela desliga o dela
    const [vinculo] = await daAna.vinculosTelegram();
    await expect(doZe.desvincularTelegram(vinculo.id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
    await daAna.desvincularTelegram(vinculo.id);
    expect(await daAna.vinculosTelegram()).toEqual([]);
    // Desligado, o bot volta a ignorar
    await mandar(tg, "50 ifood");
    expect(telegram.ultima.texto).toMatch(/^Pronto, Ana!/);
  });

  it("gerar outro código no app: o anterior deixa de valer", async () => {
    telegram = new TelegramDeMentira();
    const primeiro = await daAna.gerarCodigoTelegram();
    let segundo = await daAna.gerarCodigoTelegram();
    while (segundo.codigo === primeiro.codigo) segundo = await daAna.gerarCodigoTelegram();
    const tg = novoTelegram("Ana");
    await mandar(tg, `/vincular ${primeiro.codigo}`);
    expect(telegram.ultima.texto).toMatch(/não vale/);
    await mandar(tg, `/vincular ${segundo.codigo}`);
    expect(telegram.ultima.texto).toMatch(/^Pronto, Ana!/);
  });

  it("o aceite: 50 ifood mandado no Telegram aparece no app em menos de 5 segundos", async () => {
    telegram = new TelegramDeMentira();
    const tg = novoTelegram("Ana");
    await ligar(daAna, tg);

    // O app aberto, ouvindo o tempo real (conectar já avisa uma vez)
    let avisos = 0;
    const parar = daAna.observarLancamentos(() => avisos++);
    await esperarAte(() => avisos >= 1, 30_000);
    await pausa(1_000);
    const mes = mesDe(hojeEmSaoPaulo());

    try {
      const inicio = Date.now();
      const antes = avisos;
      await mandar(tg, "50 ifood");
      expect(telegram.ultima.texto).toContain("Delivery e restaurantes");
      await apertar(tg, "ok");
      expect(telegram.respostas.at(-1)).toBe("Lançado ✅");
      await esperarAte(() => avisos > antes, 5_000);
      const lancamentos = await daAna.lancamentosDoMes(mes);
      const tempo = Date.now() - inicio;

      const eu = await daAna.euMesmo();
      expect(lancamentos).toEqual([
        expect.objectContaining({ valorCentavos: 5000, descricao: "ifood", pagoPor: eu.id, status: "pago" }),
      ]);
      expect(tempo).toBeLessThan(5_000);
    } finally {
      parar();
    }
  }, 60_000);

  it("só o ✅ grava; o ✏️ descarta; e a prévia de uma pessoa não é de outra", async () => {
    telegram = new TelegramDeMentira();
    const tgAna = novoTelegram("Ana");
    const tgZe = novoTelegram("Zé");
    await ligar(daAna, tgAna);
    await ligar(doZe, tgZe);
    const mes = mesDe(hojeEmSaoPaulo());
    const antes = (await daAna.lancamentosDoMes(mes)).length;

    await mandar(tgAna, "80 mercado");
    await apertar(tgAna, "fix");
    await mandar(tgAna, "90 mercado");
    await apertar(tgZe, "ok");
    expect(telegram.respostas.at(-1)).toMatch(/não é sua/);
    expect(await daAna.lancamentosDoMes(mes)).toHaveLength(antes);
    expect(await doZe.lancamentosDoMes(mes)).toEqual([]);

    await apertar(tgAna, "ok");
    expect(await daAna.lancamentosDoMes(mes)).toHaveLength(antes + 1);
  });

  it("a compra parcelada entra inteira, uma parcela por mês", async () => {
    telegram = new TelegramDeMentira();
    const tg = novoTelegram("Ana");
    await ligar(daAna, tg);
    await mandar(tg, "300 geladeira 3x");
    await apertar(tg, "ok");
    const hoje = hojeEmSaoPaulo();
    const parcelas = (await daAna.lancamentosEntre(hoje, "2099-12-31")).filter((l) => l.descricao === "geladeira");
    expect(parcelas.map((l) => l.parcela?.numero).sort()).toEqual([1, 2, 3]);
    expect(parcelas.reduce((soma, l) => soma + l.valorCentavos, 0)).toBe(30_000);
  });

  it("o app não chama as funções do bot, nem lê as prévias e os limites", async () => {
    for (const [funcao, argumentos] of [
      ["bot_contexto", { p_telegram_id: 1 }],
      ["bot_permitir", { p_chave: "x", p_limite: 1, p_janela_segundos: 60 }],
      ["bot_vincular", { p_telegram_id: 1, p_nome: "x", p_codigo: "123456" }],
    ] as const) {
      const { error } = await clientes[0].rpc(funcao, argumentos);
      expect(error, funcao).not.toBeNull();
    }
    for (const tabela of ["telegram_previas", "telegram_limites"]) {
      const { error } = await clientes[0].from(tabela).select("*");
      expect(error, tabela).not.toBeNull();
    }
  });
});
