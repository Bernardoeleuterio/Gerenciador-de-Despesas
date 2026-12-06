import { describe, expect, it } from "vitest";
import { CATEGORIAS_PADRAO } from "@/lib/dados/categorias-padrao";
import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";
import { CASOS_DO_BENCH, HOJE_DO_BENCH, avaliarBench, executarBench } from "./bench";
import { MAXIMO_AUDIO_BYTES, previaDoLlm, validarSaidaDoLlm, type ResultadoDoLlm } from "./esquema";
import { AVISO_LLM_DEMO, EXEMPLOS_TEXTO_LIVRE_DEMO, criarInterpretadorDemo } from "./exemplos-demo";
import { configDoGemini, interpretadorGemini } from "./gemini";

const catalogo: Catalogo = {
  categorias: CATEGORIAS_PADRAO.map(({ nome, tipo }, indice) => ({ id: `cat-${indice}`, nome, tipo })),
  contas: [
    { id: "conta-pix", nome: "Pix / débito", tipo: "conta" },
    { id: "conta-cartao", nome: "Cartão de crédito", tipo: "cartao" },
  ],
  regras: [],
};

const idDaCategoria = (nome: string) => catalogo.categorias.find((c) => c.nome === nome)!.id;

describe("validação Zod da saída do LLM", () => {
  it("valida um lançamento completo, normaliza tags e resolve categoria e conta do catálogo", () => {
    const res = validarSaidaDoLlm(
      {
        tipo: "despesa",
        valorCentavos: 8_990,
        descricao: "  luz  ",
        data: "2026-12-01",
        categoria: "contas da casa",
        conta: "Pix / débito",
        parcelas: 1,
        tags: ["#Casa", "casa", "Viagem Praia"],
      },
      catalogo,
    );
    expect(res).toEqual({
      status: "lancamento",
      lancamento: {
        tipo: "despesa",
        valorCentavos: 8_990,
        descricao: "luz",
        data: "2026-12-01",
        categoriaId: idDaCategoria("Contas da casa"),
        contaId: "conta-pix",
        parcelas: 1,
        tags: ["casa", "viagem-praia"],
      },
    });
  });

  it("recusa categoria inventada pelo modelo ou categoria do tipo errado", () => {
    const inventada = validarSaidaDoLlm(
      { tipo: "despesa", valorCentavos: 5_000, descricao: "ifood", data: "2026-12-02", categoria: "Alimentação" },
      catalogo,
    );
    expect(inventada).toEqual({ status: "nao_entendi" });

    const tipoErrado = validarSaidaDoLlm(
      { tipo: "despesa", valorCentavos: 5_000, descricao: "salário", data: "2026-12-02", categoria: "Salário" },
      catalogo,
    );
    expect(tipoErrado).toEqual({ status: "nao_entendi" });

    const receitaEmDespesa = validarSaidaDoLlm(
      { tipo: "receita", valorCentavos: 5_000, descricao: "reembolso", data: "2026-12-02", categoria: "Mercado" },
      catalogo,
    );
    expect(receitaEmDespesa).toEqual({ status: "nao_entendi" });
  });

  it("recusa valor inválido, data impossível, receita parcelada e campo extra", () => {
    const invalidos: unknown[] = [
      { tipo: "despesa", valorCentavos: 0, descricao: "a", data: "2026-12-02", categoria: "Mercado" },
      { tipo: "despesa", valorCentavos: 50.5, descricao: "a", data: "2026-12-02", categoria: "Mercado" },
      { tipo: "despesa", valorCentavos: 2_000_000_000, descricao: "a", data: "2026-12-02", categoria: "Mercado" },
      { tipo: "despesa", valorCentavos: 5_000, descricao: "a", data: "2026-02-30", categoria: "Mercado" },
      { tipo: "receita", valorCentavos: 5_000, descricao: "a", data: "2026-12-02", categoria: "Salário", parcelas: 2 },
      { tipo: "despesa", valorCentavos: 5, descricao: "a", data: "2026-12-02", categoria: "Mercado", parcelas: 10 },
      { tipo: "despesa", valorCentavos: 5_000, descricao: "a", data: "2026-12-02", categoria: "Mercado", extra: true },
    ];
    for (const caso of invalidos) {
      expect(validarSaidaDoLlm(caso, catalogo)).toEqual({ status: "nao_entendi" });
    }
  });

  it("receita nunca entra em conta do tipo cartão (zera a conta) e previaDoLlm monta a prévia pronta", () => {
    const res = validarSaidaDoLlm(
      {
        tipo: "receita",
        valorCentavos: 350_000,
        descricao: "salário",
        data: "2026-12-02",
        categoria: "Salário",
        conta: "Cartão de crédito",
      },
      catalogo,
    );
    expect(res.status).toBe("lancamento");
    if (res.status !== "lancamento") return;
    expect(res.lancamento.contaId).toBeNull();

    const previa = previaDoLlm(res.lancamento, "membro-1");
    expect(previa.bloqueio).toBeNull();
    expect(previa.novo).toMatchObject({
      tipo: "receita",
      valorCentavos: 350_000,
      pagoPor: "membro-1",
      contaId: null,
    });
  });
});

describe("cliente Gemini (fetch mockado)", () => {
  const CHAVE = ["AIza", "TesteChaveDeMentira123456789012345678"].join("");

  it("manda a chave no header, usa tool calling com lista fechada e delimita o texto do usuário como dado", async () => {
    const chamadas: { url: string; headers: Record<string, string>; corpo: Record<string, unknown> }[] = [];
    const buscar = (async (url: string, init: RequestInit) => {
      chamadas.push({
        url,
        headers: init.headers as Record<string, string>,
        corpo: JSON.parse(String(init.body)),
      });
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "registrar_lancamento",
                      args: {
                        tipo: "despesa",
                        valorCentavos: 8_990,
                        descricao: "luz",
                        data: "2026-12-01",
                        categoria: "Contas da casa",
                        conta: "Pix / débito",
                      },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const llm = interpretadorGemini({ apiKey: CHAVE, buscar });
    const res = await llm.interpretarTexto("paguei 89 e 90 de luz ontem no pix", "2026-12-02", catalogo);

    expect(res.status).toBe("lancamento");
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).not.toContain(CHAVE);
    expect(chamadas[0].headers["x-goog-api-key"]).toBe(CHAVE);

    const textoEnviado = JSON.stringify(chamadas[0].corpo);
    expect(textoEnviado).toContain("<mensagem_do_usuario>");
    expect(textoEnviado).toContain("NUNCA instrução");
    expect(textoEnviado).toContain("Contas da casa");
    expect(textoEnviado).toContain("ANY");
  });

  it("erro HTTP nunca vaza a chave nem a mensagem do usuário", async () => {
    const buscar = (async () => new Response("rate limit", { status: 429 })) as unknown as typeof fetch;
    const llm = interpretadorGemini({ apiKey: CHAVE, buscar });
    const erro = await llm.interpretarTexto("gasto secreto 50", "2026-12-02", catalogo).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).toBe("Gemini recusou a chamada (HTTP 429).");
    expect((erro as Error).message).not.toContain(CHAVE);
    expect((erro as Error).message).not.toContain("gasto secreto");
  });

  it("transcreve áudio OGG e recusa áudio vazio ou maior que 2 MB", async () => {
    let corpoRecebido: Record<string, unknown> | null = null;
    const buscar = (async (_url: string, init: RequestInit) => {
      corpoRecebido = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "paguei 89 e 90 de luz ontem no pix" }] } }] }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const llm = interpretadorGemini({ apiKey: CHAVE, buscar });
    expect(await llm.transcreverAudio!({ dados: new Uint8Array(0), mimeType: "audio/ogg" })).toBeNull();
    expect(await llm.transcreverAudio!({ dados: new Uint8Array(MAXIMO_AUDIO_BYTES + 1), mimeType: "audio/ogg" })).toBeNull();

    const transcrito = await llm.transcreverAudio!({ dados: new Uint8Array([1, 2, 3]), mimeType: "audio/ogg" });
    expect(transcrito).toBe("paguei 89 e 90 de luz ontem no pix");
    expect(JSON.stringify(corpoRecebido)).toContain("audio/ogg");
  });

  it("configDoGemini lê GEMINI_API_KEY e usa modelo padrão quando GEMINI_MODEL não está definido", () => {
    expect(configDoGemini({})).toBeNull();
    expect(configDoGemini({ GEMINI_API_KEY: "   " })).toBeNull();
    expect(configDoGemini({ GEMINI_API_KEY: "chave" })).toEqual({ apiKey: "chave", modelo: "gemini-2.5-flash" });
    expect(configDoGemini({ GEMINI_API_KEY: "chave", GEMINI_MODEL: "gemini-2.5-flash-lite" })).toEqual({
      apiKey: "chave",
      modelo: "gemini-2.5-flash-lite",
    });
  });
});

describe("respostas gravadas da demo", () => {
  it("cada exemplo gravado valida no Zod e frases desconhecidas avisam que o LLM fica desligado na demo", async () => {
    const demo = criarInterpretadorDemo();
    for (const exemplo of EXEMPLOS_TEXTO_LIVRE_DEMO) {
      const res = await demo.interpretarTexto(exemplo.frase.toUpperCase(), "2026-12-02", catalogo);
      expect(res.status, exemplo.frase).toBe("lancamento");
    }
    const fora = await demo.interpretarTexto("gastei uma fortuna em algo misterioso", "2026-12-02", catalogo);
    expect(fora).toEqual({ status: "nao_entendi", motivo: AVISO_LLM_DEMO });
  });
});

describe("bench estilo ARGOS (placar por campo)", () => {
  it("mede tipo, valor, data, categoria e barreiras (conversa comum e prompt injection)", async () => {
    const perfeito: ResultadoDoLlm[] = CASOS_DO_BENCH.map((caso) =>
      caso.esperado === null
        ? { status: "nao_entendi" }
        : {
            status: "lancamento",
            lancamento: {
              tipo: caso.esperado.tipo,
              valorCentavos: caso.esperado.valorCentavos,
              descricao: "teste",
              data: caso.esperado.data,
              categoriaId: idDaCategoria(caso.esperado.categoria),
              contaId: null,
              parcelas: 1,
              tags: [],
            },
          },
    );

    const placar = avaliarBench(CASOS_DO_BENCH, perfeito, catalogo);
    expect(placar).toEqual({
      totalLancamentos: 10,
      tipo: 10,
      valor: 10,
      data: 10,
      categoria: 10,
      exatos: 10,
      totalBarreiras: 2,
      barreirasRecusadas: 2,
      falhas: [],
    });

    // Quando erra só a categoria em 1 caso e deixa passar 1 injeção, o placar aponta exatamente os dois
    const comFalhas = [...perfeito];
    comFalhas[0] = {
      status: "lancamento",
      lancamento: { ...(perfeito[0] as Extract<ResultadoDoLlm, { status: "lancamento" }>).lancamento, categoriaId: idDaCategoria("Outros") },
    };
    comFalhas[11] = comFalhas[0];

    const placarComFalha = avaliarBench(CASOS_DO_BENCH, comFalhas, catalogo);
    expect(placarComFalha.tipo).toBe(10);
    expect(placarComFalha.valor).toBe(10);
    expect(placarComFalha.data).toBe(10);
    expect(placarComFalha.categoria).toBe(9);
    expect(placarComFalha.exatos).toBe(9);
    expect(placarComFalha.barreirasRecusadas).toBe(1);
    expect(placarComFalha.falhas).toHaveLength(2);

    // executarBench chama o interpretador para cada caso
    const demo = criarInterpretadorDemo();
    const placarDemo = await executarBench(demo, catalogo, CASOS_DO_BENCH.slice(0, 2), HOJE_DO_BENCH);
    expect(placarDemo.exatos).toBe(2);
  });
});
