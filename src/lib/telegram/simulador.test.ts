import { beforeEach, describe, expect, it } from "vitest";
import { RepositorioDemo } from "@/lib/dados/demo";
import { AJUDA, DESCARTADA, NAO_E_SUA } from "./mensagens";
import {
  BOAS_VINDAS_GRUPO,
  EXEMPLOS_AUDIO_DEMO,
  criarSimuladorDoBot,
  resumirLancadosPeloBot,
  type EstadoDoSimulador,
  type SimuladorDoBot,
} from "./simulador";

// 2 de dezembro de 2026, às 10h em São Paulo
const AGORA = new Date("2026-12-02T13:00:00Z");

let repo: RepositorioDemo;
let simulador: SimuladorDoBot;

function ultimaDoBot(estado: EstadoDoSimulador, chat: "private" | "group" = "private") {
  return estado.mensagens.filter((m) => m.chat === chat && m.autor === "bot").at(-1)!;
}

beforeEach(() => {
  repo = new RepositorioDemo();
  simulador = criarSimuladorDoBot(repo, { agora: () => AGORA });
});

describe("bot simulado na demo", () => {
  it("começa com a ajuda no privado e o recado do grupo", () => {
    const inicial = simulador.estado();
    expect(ultimaDoBot(inicial, "private").texto).toBe(AJUDA);
    expect(ultimaDoBot(inicial, "group").texto).toBe(BOAS_VINDAS_GRUPO);
    expect(inicial.lancados).toEqual([]);
  });

  it("50 ifood mostra a prévia com ✅ e ✏️, e só grava no repositório depois do ✅", async () => {
    const previa = await simulador.enviar("50 ifood");
    const msg = ultimaDoBot(previa);
    expect(msg.texto).toBe("Lançar?\n💸 R$ 50,00 · Delivery e restaurantes\n📝 ifood\n📅 hoje");
    expect(msg.botoes?.[0].map((b) => b.texto)).toEqual(["✅ Confirmar", "✏️ Corrigir"]);
    expect(await repo.lancamentosDoMes("2026-12")).toEqual([]);

    const botaoConfirmar = msg.botoes![0][0];
    const confirmado = await simulador.apertarBotao(msg.id, botaoConfirmar.dados);
    expect(confirmado.aviso).toBe("Lançado ✅");
    expect(ultimaDoBot(confirmado).texto).toBe("✅ Lançado\n💸 R$ 50,00 · Delivery e restaurantes\n📝 ifood\n📅 hoje");
    expect(ultimaDoBot(confirmado).botoes).toBeUndefined();

    const noMes = await repo.lancamentosDoMes("2026-12");
    expect(noMes).toHaveLength(1);
    expect(noMes[0]).toMatchObject({
      tipo: "despesa",
      valorCentavos: 5000,
      data: "2026-12-02",
      descricao: "ifood",
      tags: [],
    });
    expect(confirmado.lancados).toHaveLength(1);
  });

  it("apertar ✅ duas vezes não grava em dobro", async () => {
    const previa = await simulador.enviar("50 ifood");
    const msg = ultimaDoBot(previa);
    const dados = msg.botoes![0][0].dados;
    await simulador.apertarBotao(msg.id, dados);
    const segunda = await simulador.apertarBotao(msg.id, dados);

    expect(segunda.aviso).toBe(NAO_E_SUA);
    expect(await repo.lancamentosDoMes("2026-12")).toHaveLength(1);
  });

  it("✏️ Corrigir descarta a prévia sem gravar nada", async () => {
    const previa = await simulador.enviar("50 ifod");
    const msg = ultimaDoBot(previa);
    const botaoCorrigir = msg.botoes![0][1];

    const descartado = await simulador.apertarBotao(msg.id, botaoCorrigir.dados);
    expect(ultimaDoBot(descartado).texto).toBe(DESCARTADA);
    expect(ultimaDoBot(descartado).botoes).toBeUndefined();
    expect(await repo.lancamentosDoMes("2026-12")).toEqual([]);
    expect(descartado.lancados).toEqual([]);
  });

  it("grava compra parcelada como parcelas ligadas nos meses certos", async () => {
    const previa = await simulador.enviar("600 geladeira 10x cartão");
    const msg = ultimaDoBot(previa);
    expect(msg.texto).toContain("🗓️ 10x de R$ 60,00");
    expect(msg.texto).toContain("💳 Cartão de crédito");

    const confirmado = await simulador.apertarBotao(msg.id, msg.botoes![0][0].dados);
    expect(ultimaDoBot(confirmado).texto).toMatch(/^✅ Lançado, em 10 parcelas\n/);
    expect(confirmado.lancados).toHaveLength(10);

    const dezembro = await repo.lancamentosDoMes("2026-12");
    const janeiro = await repo.lancamentosDoMes("2027-01");
    expect(dezembro).toHaveLength(1);
    expect(janeiro).toHaveLength(1);
    expect(dezembro[0].parcela).toMatchObject({ numero: 1, total: 10 });
    expect(janeiro[0].parcela).toMatchObject({ numero: 2, total: 10 });
    expect(dezembro[0].parcela?.parcelamentoId).toBe(janeiro[0].parcela?.parcelamentoId);
  });

  it("grava receita e tags pelo mesmo fluxo", async () => {
    const rec = await simulador.enviar("+3500 salário");
    const msgRec = ultimaDoBot(rec);
    await simulador.apertarBotao(msgRec.id, msgRec.botoes![0][0].dados);

    const tag = await simulador.enviar("120 restaurante #viagem-praia");
    const msgTag = ultimaDoBot(tag);
    await simulador.apertarBotao(msgTag.id, msgTag.botoes![0][0].dados);

    const noMes = await repo.lancamentosDoMes("2026-12");
    expect(noMes).toHaveLength(2);
    expect(noMes.find((l) => l.tipo === "receita")?.valorCentavos).toBe(350_000);
    expect(noMes.find((l) => l.tags.includes("viagem-praia"))?.valorCentavos).toBe(12_000);
  });

  it("no grupo, ignora conversa comum e só responde ao que parece lançamento", async () => {
    const antes = simulador.estado().mensagens.filter((m) => m.chat === "group" && m.autor === "bot").length;
    const depois = await simulador.enviar("chego em 10 minutos", "group");
    const botsDepois = depois.mensagens.filter((m) => m.chat === "group" && m.autor === "bot").length;
    expect(botsDepois).toBe(antes);

    const gasto = await simulador.enviar("50 ifood", "group");
    expect(ultimaDoBot(gasto, "group").texto).toContain("💸 R$ 50,00 · Delivery e restaurantes");
  });

  it("usa as regras de categoria já ensinadas na família", async () => {
    const categorias = await repo.categorias();
    const saude = categorias.find((c) => c.nome === "Saúde")!;
    await repo.salvarRegra("seu ze", saude.id);

    const previa = await simulador.enviar("40 seu ze");
    expect(ultimaDoBot(previa).texto).toContain("💸 R$ 40,00 · Saúde");
  });

  it("texto vazio ou só espaços não envia nada", async () => {
    const antes = simulador.estado().mensagens.length;
    const depois = await simulador.enviar("   ");
    expect(depois.mensagens).toHaveLength(antes);
  });

  it("resumirLancadosPeloBot agrupa a compra parcelada numa linha só, com o total certo", async () => {
    const gasto = await simulador.enviar("50 ifood");
    await simulador.apertarBotao(ultimaDoBot(gasto).id, ultimaDoBot(gasto).botoes![0][0].dados);

    const compra = await simulador.enviar("100 tênis 3x cartão");
    const confirmado = await simulador.apertarBotao(ultimaDoBot(compra).id, ultimaDoBot(compra).botoes![0][0].dados);

    const itens = resumirLancadosPeloBot(confirmado.lancados);
    expect(itens).toHaveLength(2);
    expect(itens[0]).toMatchObject({
      descricao: "tênis",
      totalCentavos: 10_000,
      parcelas: 3,
      data: "2026-12-02",
    });
    expect(itens[1]).toMatchObject({
      descricao: "ifood",
      totalCentavos: 5_000,
      parcelas: 1,
      data: "2026-12-02",
    });
  });

  it("frase solta gravada e áudio simulado passam pelo mesmo fluxo com confirmação ✅", async () => {
    const textoLivre = await simulador.enviar("paguei 89 e 90 de luz ontem no pix");
    const msgTexto = ultimaDoBot(textoLivre);
    expect(msgTexto.texto).toContain("💸 R$ 89,90 · Contas da casa");
    expect(msgTexto.texto).toContain("📅 ontem");
    expect(msgTexto.texto).toContain("💳 Pix / débito");
    expect(await repo.lancamentosDoMes("2026-12")).toEqual([]);

    await simulador.apertarBotao(msgTexto.id, msgTexto.botoes![0][0].dados);
    expect(await repo.lancamentosDoMes("2026-12")).toHaveLength(1);

    const audio = await simulador.enviarAudio(EXEMPLOS_AUDIO_DEMO[1]);
    const msgAudio = ultimaDoBot(audio);
    expect(msgAudio.texto).toContain('🎤 "comprei remédio na farmácia por trinta e dois e noventa"');
    expect(msgAudio.texto).toContain("💸 R$ 32,90 · Saúde");

    await simulador.apertarBotao(msgAudio.id, msgAudio.botoes![0][0].dados);
    expect(await repo.lancamentosDoMes("2026-12")).toHaveLength(2);
  });
});
