import { describe, expect, it } from "vitest";
import type { Categoria, Lancamento, Meta, MovimentoDaMeta, Orcamento } from "@/lib/dados/repositorio";
import { sorteador } from "@/lib/sorteio";
import {
  alertaDoOrcamento,
  limiteNoMes,
  limitesNoMes,
  metaNoPlano,
  orcamentoDasCategorias,
  porcentagemDoLimite,
  progressoDaMeta,
  proximoLimite,
  rendaComDestino,
  ritmoDoMes,
  situacaoDoLimite,
  totalDoOrcamento,
} from "./orcamento";

let sequencia = 0;
function lancamento(dados: Partial<Lancamento>): Lancamento {
  sequencia += 1;
  return {
    id: `l${sequencia}`,
    tipo: "despesa",
    valorCentavos: 1000,
    data: "2026-12-10",
    descricao: "teste",
    categoriaId: "mercado",
    contaId: null,
    pagoPor: "ana",
    status: "pago",
    parcela: null,
    tags: [],
    ...dados,
  };
}

function limite(categoriaId: string, mes: string, limiteCentavos: number | null): Orcamento {
  sequencia += 1;
  return { id: `o${sequencia}`, categoriaId, mes, limiteCentavos };
}

function movimento(metaId: string, data: string, valorCentavos: number): MovimentoDaMeta {
  sequencia += 1;
  return { id: `m${sequencia}`, metaId, data, valorCentavos };
}

const categorias: Categoria[] = [
  { id: "mercado", nome: "Mercado", icone: "🛒", tipo: "despesa" },
  { id: "lazer", nome: "Lazer", icone: "🎬", tipo: "despesa" },
  { id: "pets", nome: "Pets", icone: "🐾", tipo: "despesa" },
  { id: "moradia", nome: "Moradia", icone: "🏠", tipo: "despesa" },
  { id: "salario", nome: "Salário", icone: "💰", tipo: "receita" },
];

describe("o limite que vale no mês", () => {
  const orcamentos = [
    limite("mercado", "2026-10", 150_000),
    limite("mercado", "2027-01", 180_000),
    limite("mercado", "2027-03", null),
    limite("lazer", "2026-12", 40_000),
  ];

  it("vale do mês em que foi definido em diante, até o próximo; nulo tira o limite", () => {
    const doMercado = (mes: string) => limiteNoMes(orcamentos, "mercado", mes)?.limiteCentavos;
    expect(doMercado("2026-09")).toBeUndefined();
    expect(["2026-10", "2026-11", "2026-12"].map(doMercado)).toEqual([150_000, 150_000, 150_000]);
    expect(["2027-01", "2027-02"].map(doMercado)).toEqual([180_000, 180_000]);
    expect(["2027-03", "2028-07"].map(doMercado)).toEqual([null, null]);
  });

  it("os limites do mês: só as categorias com limite", () => {
    expect(limitesNoMes(orcamentos, "2026-11")).toEqual(new Map([["mercado", 150_000]]));
    expect(limitesNoMes(orcamentos, "2027-01")).toEqual(
      new Map([
        ["mercado", 180_000],
        ["lazer", 40_000],
      ]),
    );
    expect(limitesNoMes(orcamentos, "2027-04")).toEqual(new Map([["lazer", 40_000]]));
  });

  it("o próximo limite definido é até onde vale o de agora", () => {
    expect(proximoLimite(orcamentos, "mercado", "2026-11")?.mes).toBe("2027-01");
    expect(proximoLimite(orcamentos, "mercado", "2027-01")?.mes).toBe("2027-03");
    expect(proximoLimite(orcamentos, "lazer", "2026-12")).toBeNull();
  });
});

describe("situação e porcentagem", () => {
  it("de 80% em diante, perto; de 100% em diante (chegar no limite já conta), passou", () => {
    expect(situacaoDoLimite(0, 100_000)).toBe("ok");
    expect(situacaoDoLimite(79_999, 100_000)).toBe("ok");
    expect(situacaoDoLimite(80_000, 100_000)).toBe("perto");
    expect(situacaoDoLimite(99_999, 100_000)).toBe("perto");
    expect(situacaoDoLimite(100_000, 100_000)).toBe("passou");
    expect(situacaoDoLimite(250_000, 100_000)).toBe("passou");
    // 80% de um limite quebrado, sem arredondar: 80% de R$ 0,33 é R$ 0,264
    expect(situacaoDoLimite(26, 33)).toBe("ok");
    expect(situacaoDoLimite(27, 33)).toBe("perto");
  });

  it("a porcentagem arredonda para baixo: 79,9% não aparece como 80%", () => {
    expect(porcentagemDoLimite(79_999, 100_000)).toBe(79);
    expect(porcentagemDoLimite(80_000, 100_000)).toBe(80);
    expect(porcentagemDoLimite(150_000, 100_000)).toBe(150);
  });

  it("a situação e a porcentagem concordam, sorteando limites e gastos", () => {
    const sorteio = sorteador(12);
    for (let vez = 0; vez < 2_000; vez++) {
      const limiteCentavos = sorteio.inteiro(1, 1_000_000);
      const gastoCentavos = sorteio.inteiro(0, 2_000_000);
      const porcentagem = porcentagemDoLimite(gastoCentavos, limiteCentavos);
      const esperada = porcentagem >= 100 ? "passou" : porcentagem >= 80 ? "perto" : "ok";
      expect(situacaoDoLimite(gastoCentavos, limiteCentavos), `${gastoCentavos} de ${limiteCentavos}`).toBe(esperada);
    }
  });
});

describe("o orçamento das categorias no mês", () => {
  const orcamentos = [limite("mercado", "2026-11", 100_000), limite("lazer", "2026-12", 40_000), limite("moradia", "2026-12", 250_000)];
  const lancamentos = [
    lancamento({ categoriaId: "mercado", valorCentavos: 85_000 }),
    lancamento({ categoriaId: "lazer", valorCentavos: 10_000 }),
    lancamento({ categoriaId: "moradia", valorCentavos: 220_000, status: "previsto" }),
    lancamento({ categoriaId: "pets", valorCentavos: 15_000 }),
    lancamento({ categoriaId: "salario", tipo: "receita", valorCentavos: 500_000 }),
  ];

  it("cada categoria de gasto, com o gasto pago e o previsto à parte; com limite primeiro, da mais perto de estourar", () => {
    const linhas = orcamentoDasCategorias(lancamentos, orcamentos, "2026-12", categorias);
    expect(linhas).toEqual([
      { categoriaId: "mercado", limiteCentavos: 100_000, gastoCentavos: 85_000, previstoCentavos: 0, situacao: "perto" },
      { categoriaId: "lazer", limiteCentavos: 40_000, gastoCentavos: 10_000, previstoCentavos: 0, situacao: "ok" },
      { categoriaId: "moradia", limiteCentavos: 250_000, gastoCentavos: 0, previstoCentavos: 220_000, situacao: "ok" },
      { categoriaId: "pets", limiteCentavos: null, gastoCentavos: 15_000, previstoCentavos: 0, situacao: null },
    ]);
  });

  it("o total soma só as categorias com limite", () => {
    const linhas = orcamentoDasCategorias(lancamentos, orcamentos, "2026-12", categorias);
    expect(totalDoOrcamento(linhas)).toEqual({ limiteCentavos: 390_000, gastoCentavos: 95_000, previstoCentavos: 220_000 });
  });
});

describe("o ritmo do mês", () => {
  const linha = (categoriaId: string, limiteCentavos: number | null, gastoCentavos: number) => ({
    categoriaId,
    limiteCentavos,
    gastoCentavos,
    previstoCentavos: 0,
    situacao: null,
  });
  const fixa = (categoriaId: string, dia: number, valorCentavos: number, tipo: "despesa" | "receita" = "despesa") => {
    sequencia += 1;
    return { id: `r${sequencia}`, tipo, descricao: "fixa", valorCentavos, dia, categoriaId, contaId: null, pagoPor: null };
  };

  it("sem conta fixa, o limite se espalha igual pelos dias: no dia 16 de 31, 16/31 dele", () => {
    const ritmo = ritmoDoMes([linha("mercado", 310_000, 100_000), linha("pets", null, 50_000)], [], "2026-12", "2026-12-16");
    expect(ritmo).toMatchObject({ dia: 16, dias: 31, esperadoCentavos: 160_000, diferencaCentavos: -60_000, fixasVencidasCentavos: 0 });
    expect(ritmo?.esperadoPorCategoria).toEqual(new Map([["mercado", 160_000]]));
  });

  it("a conta fixa conta inteira a partir do vencimento; só o resto do limite se espalha", () => {
    // Moradia: limite R$ 2.500, aluguel R$ 2.200 no dia 10. Até o dia 9, só o resto (R$ 300) se espalha
    const linhas = [linha("moradia", 250_000, 0)];
    const aluguel = [fixa("moradia", 10, 220_000), fixa("salario", 5, 500_000, "receita")];
    expect(ritmoDoMes(linhas, aluguel, "2026-12", "2026-12-09")?.esperadoCentavos).toBe(Math.round((30_000 * 9) / 31));
    const dia10 = ritmoDoMes([linha("moradia", 250_000, 220_000)], aluguel, "2026-12", "2026-12-10");
    expect(dia10).toMatchObject({ esperadoCentavos: 220_000 + Math.round((30_000 * 10) / 31), fixasVencidasCentavos: 220_000 });
    expect(dia10!.diferencaCentavos).toBeLessThan(0);
    // No último dia, o esperado é o limite inteiro
    expect(ritmoDoMes(linhas, aluguel, "2026-12", "2026-12-31")?.esperadoCentavos).toBe(250_000);
  });

  it("conta fixa maior que o limite: conta inteira, e nada mais se espalha", () => {
    const ritmo = ritmoDoMes([linha("moradia", 200_000, 0)], [fixa("moradia", 10, 220_000)], "2026-12", "2026-12-20");
    expect(ritmo?.esperadoCentavos).toBe(220_000);
  });

  it("só no mês de hoje, e só com algum limite", () => {
    expect(ritmoDoMes([linha("mercado", 310_000, 0)], [], "2026-11", "2026-12-16")).toBeNull();
    expect(ritmoDoMes([linha("mercado", null, 0)], [], "2026-12", "2026-12-16")).toBeNull();
  });
});

describe("o aviso na hora em que acontece", () => {
  const limites = new Map([
    ["mercado", 100_000],
    ["lazer", 40_000],
  ]);
  const antes = [lancamento({ categoriaId: "mercado", valorCentavos: 70_000 }), lancamento({ categoriaId: "lazer", valorCentavos: 35_000 })];

  it("chegou a 80%: avisa uma vez; quem já estava lá não avisa de novo", () => {
    const depois = [...antes, lancamento({ categoriaId: "mercado", valorCentavos: 15_000 })];
    expect(alertaDoOrcamento(antes, depois, limites)).toEqual({
      categoriaId: "mercado",
      situacao: "perto",
      gastoCentavos: 85_000,
      limiteCentavos: 100_000,
    });
    const maisUm = [...depois, lancamento({ categoriaId: "mercado", valorCentavos: 5_000 })];
    expect(alertaDoOrcamento(depois, maisUm, limites)).toBeNull();
  });

  it("passou do limite (ou chegou nele): avisa, mesmo vindo direto de baixo de 80%", () => {
    const depois = [...antes, lancamento({ categoriaId: "mercado", valorCentavos: 30_000 })];
    expect(alertaDoOrcamento(antes, depois, limites)).toMatchObject({ categoriaId: "mercado", situacao: "passou" });
    const lazer = [...antes, lancamento({ categoriaId: "lazer", valorCentavos: 5_000 })];
    expect(alertaDoOrcamento(antes, lazer, limites)).toMatchObject({ categoriaId: "lazer", situacao: "passou" });
  });

  it("previsto, receita, categoria sem limite ou gasto que diminuiu: nada", () => {
    for (const extra of [
      lancamento({ categoriaId: "mercado", valorCentavos: 50_000, status: "previsto" }),
      lancamento({ categoriaId: "salario", valorCentavos: 50_000, tipo: "receita" }),
      lancamento({ categoriaId: "pets", valorCentavos: 50_000 }),
    ]) {
      expect(alertaDoOrcamento(antes, [...antes, extra], limites)).toBeNull();
    }
    expect(alertaDoOrcamento(antes, antes.slice(1), limites)).toBeNull();
  });

  it("duas categorias de uma vez: avisa a mais grave", () => {
    const depois = [
      ...antes,
      lancamento({ categoriaId: "mercado", valorCentavos: 12_000 }),
      lancamento({ categoriaId: "lazer", valorCentavos: 10_000 }),
    ];
    expect(alertaDoOrcamento(antes, depois, limites)).toMatchObject({ categoriaId: "lazer", situacao: "passou" });
  });
});

describe("metas e a renda com destino", () => {
  const viagem: Meta = { id: "viagem", nome: "Viagem", alvoCentavos: 600_000, porMesCentavos: 50_000, desde: "2026-10" };
  const reserva: Meta = { id: "reserva", nome: "Reserva", alvoCentavos: 100_000, porMesCentavos: 30_000, desde: "2026-12" };

  it("o progresso: o que já foi guardado (o que entrou menos o que saiu), quanto falta e quando chega lá", () => {
    const movimentos = [
      movimento("viagem", "2026-10-06", 50_000),
      movimento("viagem", "2026-11-06", 50_000),
      movimento("viagem", "2026-11-20", -20_000),
      movimento("reserva", "2026-12-06", 30_000),
    ];
    // Faltam R$ 5.200: cabem R$ 500 em dezembro, e os R$ 4.700 restantes pedem mais 10 meses
    expect(progressoDaMeta(viagem, movimentos, "2026-12")).toEqual({
      guardadoCentavos: 80_000,
      faltaCentavos: 520_000,
      alcancada: false,
      chegaEm: "2027-10",
    });
    // O de dezembro já entrou: o resto, a partir de janeiro
    const comDezembro = [...movimentos, movimento("viagem", "2026-12-06", 50_000)];
    expect(progressoDaMeta(viagem, comDezembro, "2026-12").chegaEm).toBe("2027-10");
    expect(progressoDaMeta(viagem, comDezembro, "2026-12").faltaCentavos).toBe(470_000);
  });

  it("o que falta cabe no mês de hoje: chega lá neste mês; passou do alvo: alcançada, sem falta negativa", () => {
    const quase = [movimento("reserva", "2026-12-01", 80_000)];
    expect(progressoDaMeta(reserva, quase, "2026-12")).toMatchObject({ faltaCentavos: 20_000, chegaEm: "2027-01" });
    expect(progressoDaMeta(reserva, [movimento("reserva", "2026-11-01", 80_000)], "2026-12").chegaEm).toBe("2026-12");
    expect(progressoDaMeta(reserva, [movimento("reserva", "2026-12-01", 120_000)], "2026-12")).toEqual({
      guardadoCentavos: 120_000,
      faltaCentavos: 0,
      alcancada: true,
      chegaEm: null,
    });
  });

  it("a meta pede dinheiro do mês em que entrou no plano até o mês em que chega lá", () => {
    const movimentos = [movimento("reserva", "2026-12-06", 30_000), movimento("reserva", "2027-01-06", 70_000)];
    expect(metaNoPlano(reserva, movimentos, "2026-11")).toBe(false);
    expect(metaNoPlano(reserva, movimentos, "2026-12")).toBe(true);
    // Chegou lá em janeiro: ainda conta em janeiro, e sai do plano em fevereiro
    expect(metaNoPlano(reserva, movimentos, "2027-01")).toBe(true);
    expect(metaNoPlano(reserva, movimentos, "2027-02")).toBe(false);
  });

  it("renda com destino: a renda do mês (a que entrou e a prevista), menos os limites e as metas", () => {
    const lancamentos = [
      lancamento({ categoriaId: "salario", tipo: "receita", valorCentavos: 420_000 }),
      lancamento({ categoriaId: "salario", tipo: "receita", valorCentavos: 300_000, status: "previsto" }),
      lancamento({ categoriaId: "mercado", valorCentavos: 99_000 }),
    ];
    const orcamentos = [limite("mercado", "2026-11", 150_000), limite("moradia", "2026-12", 250_000)];
    expect(rendaComDestino({ lancamentos, orcamentos, metas: [viagem, reserva], movimentos: [], mes: "2026-12" })).toEqual({
      rendaCentavos: 720_000,
      limitesCentavos: 400_000,
      metasCentavos: 80_000,
      semDestinoCentavos: 240_000,
    });
    // Em novembro, a reserva ainda não estava no plano, nem o limite da moradia
    expect(rendaComDestino({ lancamentos: [], orcamentos, metas: [viagem, reserva], movimentos: [], mes: "2026-11" })).toEqual({
      rendaCentavos: 0,
      limitesCentavos: 150_000,
      metasCentavos: 50_000,
      semDestinoCentavos: -200_000,
    });
  });
});
