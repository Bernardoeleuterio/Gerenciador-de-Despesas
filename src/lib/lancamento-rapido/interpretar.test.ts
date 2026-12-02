import { describe, expect, it } from "vitest";
import { interpretar, type Catalogo } from "./interpretar";

const HOJE = "2026-11-25";

const CATALOGO: Catalogo = {
  categorias: [
    { id: "mercado", nome: "Mercado", tipo: "despesa" },
    { id: "delivery", nome: "Delivery e restaurantes", tipo: "despesa" },
    { id: "saude", nome: "Saúde", tipo: "despesa" },
    { id: "salario", nome: "Salário", tipo: "receita" },
  ],
  contas: [
    { id: "nubank", nome: "Nubank", tipo: "cartao" },
    { id: "inter", nome: "Cartão Inter", tipo: "cartao" },
  ],
  regras: [],
};

describe("interpretar", () => {
  it("com mais de um número e nada que diga qual é o valor, não chuta: oferece os dois", () => {
    const resultado = interpretar("2 pizzas 80", HOJE, CATALOGO);
    expect(resultado.valorCentavos).toBeNull();
    expect(resultado.valoresPossiveis).toEqual([
      { valorCentavos: 200, descricao: "pizzas 80" },
      { valorCentavos: 8_000, descricao: "2 pizzas" },
    ]);
    // A categoria não depende de qual for o valor
    expect(resultado.categoriaId).toBe("delivery");
  });

  it("sem número nenhum, pede o valor e não oferece nada", () => {
    expect(interpretar("ifood", HOJE, CATALOGO)).toMatchObject({
      valorCentavos: null,
      valoresPossiveis: [],
    });
  });

  it("a regra da família passa na frente da palavra-chave", () => {
    const comRegra = { ...CATALOGO, regras: [{ termo: "Farmácia", categoriaId: "mercado" }] };
    expect(interpretar("farmácia 30", HOJE, comRegra)).toMatchObject({
      categoriaId: "mercado",
      categoriaPor: "regra",
    });
  });

  it("regra que aponta para categoria que não existe mais é ignorada", () => {
    const comRegra = { ...CATALOGO, regras: [{ termo: "farmácia", categoriaId: "apagada" }] };
    expect(interpretar("farmácia 30", HOJE, comRegra)).toMatchObject({
      categoriaId: "saude",
      categoriaPor: "palavra-chave",
    });
  });

  it("receita só vai para categoria de receita", () => {
    const comRegra = {
      ...CATALOGO,
      regras: [
        { termo: "salário", categoriaId: "salario" },
        { termo: "mercado", categoriaId: "mercado" },
      ],
    };
    expect(interpretar("+3500 salário", HOJE, comRegra)).toMatchObject({
      tipo: "receita",
      categoriaId: "salario",
    });
    // "mercado" é palavra de despesa: numa receita, não vale
    expect(interpretar("+50 reembolso mercado", HOJE, comRegra).categoriaId).toBeNull();
  });

  it("o tipo escolhido no chip vale mais que o '+', e a categoria vem do tipo escolhido", () => {
    // Sem "+", mas o chip diz receita: "salário" já acha a categoria de receita
    expect(interpretar("3500 salário", HOJE, CATALOGO, "receita")).toMatchObject({
      tipo: "receita",
      valorCentavos: 350_000,
      categoriaId: "salario",
    });
    // Com "+", mas o chip diz gasto: o "+" sai do valor e não vira descrição
    expect(interpretar("+50 mercado", HOJE, CATALOGO, "despesa")).toMatchObject({
      tipo: "despesa",
      valorCentavos: 5_000,
      descricao: "mercado",
      categoriaId: "mercado",
    });
    expect(interpretar("+ 50 mercado", HOJE, CATALOGO, "despesa")).toMatchObject({
      valorCentavos: 5_000,
      descricao: "mercado",
    });
  });

  it("forma de pagamento sem conta daquele tipo: sai da descrição, e a conta fica para a tela", () => {
    expect(interpretar("50 mercado pix", HOJE, CATALOGO)).toMatchObject({
      descricao: "mercado",
      contaId: null,
      contasPossiveis: [],
    });
  });

  it("dois cartões citados pelo nome: a tela pergunta qual", () => {
    expect(interpretar("50 mercado nubank inter", HOJE, CATALOGO)).toMatchObject({
      contaId: null,
      contasPossiveis: ["nubank", "inter"],
    });
  });

  it("mais de 48 parcelas não é parcela (o banco não aceita): fica na descrição", () => {
    expect(interpretar("geladeira 600 60x", HOJE, CATALOGO)).toMatchObject({
      parcelas: 1,
      valorCentavos: 60_000,
      descricao: "geladeira 60x",
    });
  });

  it("valor acima de R$ 10 milhões não é valor", () => {
    expect(interpretar("11987654321 mercado", HOJE, CATALOGO).valorCentavos).toBeNull();
  });

  it("parcela de valor alto que estoura o limite não multiplica", () => {
    const resultado = interpretar("48x de 9.000.000 terreno", HOJE, CATALOGO);
    expect(resultado.parcelas).toBe(48);
    expect(resultado.valorCentavos).toBe(900_000_000);
  });

  it("guarda a descrição como foi digitada, com maiúsculas e acentos", () => {
    expect(interpretar("Almoço com a Ana 42", HOJE, CATALOGO).descricao).toBe("Almoço com a Ana");
  });

  it("é pura: mesma entrada, mesma saída, e não mexe no catálogo", () => {
    const congelado = structuredClone(CATALOGO);
    const primeira = interpretar("50 ifood ontem nubank", HOJE, CATALOGO);
    expect(interpretar("50 ifood ontem nubank", HOJE, CATALOGO)).toEqual(primeira);
    expect(CATALOGO).toEqual(congelado);
  });

  it("texto vazio ou só espaços: nada, sem erro", () => {
    expect(interpretar("   ", HOJE, CATALOGO)).toMatchObject({
      valorCentavos: null,
      descricao: "",
      categoriaId: null,
      data: HOJE,
    });
  });
});

describe("tags", () => {
  it("#viagem-praia vira tag e sai da descrição; a categoria continua vindo das palavras", () => {
    expect(interpretar("120 restaurante #viagem-praia", HOJE, CATALOGO)).toMatchObject({
      valorCentavos: 12_000,
      descricao: "restaurante",
      categoriaId: "delivery",
      tags: ["viagem-praia"],
    });
  });

  it("em qualquer lugar do texto, normalizadas e sem repetir", () => {
    expect(interpretar("#Viagem_Praia 32,90 farmácia #ferias ontem #viagem-praia", HOJE, CATALOGO)).toMatchObject({
      valorCentavos: 3_290,
      descricao: "farmácia",
      data: "2026-11-24",
      categoriaId: "saude",
      tags: ["viagem-praia", "ferias"],
    });
  });

  it("número na tag não é valor, e palavra na tag não decide a categoria", () => {
    expect(interpretar("50 presente #natal-2026", HOJE, CATALOGO)).toMatchObject({ valorCentavos: 5_000, tags: ["natal-2026"] });
    expect(interpretar("80 #mercado-livre", HOJE, CATALOGO)).toMatchObject({
      valorCentavos: 8_000,
      categoriaId: null,
      tags: ["mercado-livre"],
    });
  });

  it("um # sozinho só sai do texto; sem #, nenhuma tag", () => {
    expect(interpretar("50 ifood #", HOJE, CATALOGO)).toMatchObject({ descricao: "ifood", tags: [] });
    expect(interpretar("50 ifood", HOJE, CATALOGO).tags).toEqual([]);
  });
});
