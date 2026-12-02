import { describe, expect, it } from "vitest";
import { familiaDeExemplo } from "@/lib/dados/exemplo";
import type { Lancamento, Recorrencia } from "@/lib/dados/repositorio";
import { mesDe } from "@/lib/meses";
import { eTempoDoResumo, fecharOMes, periodoDoFechamento } from "./fechamento";
import { resumir } from "./resumo";

let sequencia = 0;
function lancamento(dados: Partial<Lancamento>): Lancamento {
  sequencia += 1;
  return {
    id: `l${sequencia}`,
    tipo: "despesa",
    valorCentavos: 1000,
    data: "2026-11-10",
    descricao: "teste",
    categoriaId: "mercado",
    contaId: null,
    pagoPor: null,
    status: "pago",
    parcela: null,
    tags: [],
    ...dados,
  };
}

function contaFixa(dados: Partial<Recorrencia>): Recorrencia {
  sequencia += 1;
  return {
    id: `r${sequencia}`,
    tipo: "despesa",
    descricao: "conta",
    valorCentavos: 10000,
    dia: 10,
    categoriaId: "moradia",
    contaId: null,
    pagoPor: null,
    ...dados,
  };
}

describe("quando o resumo aparece", () => {
  it("do dia 1 ao 7 do mês; no dia 8, não mais", () => {
    expect(eTempoDoResumo("2026-12-01")).toBe(true);
    expect(eTempoDoResumo("2026-12-07")).toBe(true);
    expect(eTempoDoResumo("2026-12-08")).toBe(false);
    expect(eTempoDoResumo("2026-12-31")).toBe(false);
  });

  it("busca o mês que fechou e o anterior a ele, também na virada do ano", () => {
    expect(periodoDoFechamento("2026-12")).toEqual({ de: "2026-10-01", ate: "2026-11-30" });
    expect(periodoDoFechamento("2027-01")).toEqual({ de: "2026-11-01", ate: "2026-12-31" });
    expect(periodoDoFechamento("2027-03")).toEqual({ de: "2027-01-01", ate: "2027-02-28" });
  });
});

describe("fecharOMes", () => {
  it("o gasto do mês que fechou, o do anterior e as três maiores categorias", () => {
    const lancamentos = [
      lancamento({ data: "2026-10-05", valorCentavos: 50000 }),
      lancamento({ data: "2026-11-02", valorCentavos: 30000, categoriaId: "mercado" }),
      lancamento({ data: "2026-11-03", valorCentavos: 25000, categoriaId: "mercado" }),
      lancamento({ data: "2026-11-10", valorCentavos: 220000, categoriaId: "moradia" }),
      lancamento({ data: "2026-11-12", valorCentavos: 8000, categoriaId: "delivery" }),
      lancamento({ data: "2026-11-15", valorCentavos: 3000, categoriaId: "pets" }),
      // Fora do gasto, como na tela do mês: a receita e o previsto
      lancamento({ data: "2026-11-05", valorCentavos: 420000, tipo: "receita", categoriaId: "salario" }),
      lancamento({ data: "2026-11-20", valorCentavos: 15000, status: "previsto", categoriaId: "contas" }),
      // E o mês novo não entra no mês que fechou
      lancamento({ data: "2026-12-01", valorCentavos: 9999 }),
    ];
    const fechamento = fecharOMes(lancamentos, [], "2026-12");
    expect(fechamento).toMatchObject({
      mes: "2026-11",
      despesasCentavos: 286000,
      anteriorCentavos: 50000,
      maiores: [
        { categoriaId: "moradia", totalCentavos: 220000 },
        { categoriaId: "mercado", totalCentavos: 55000 },
        { categoriaId: "delivery", totalCentavos: 8000 },
      ],
    });
  });

  it("sem gasto no mês que fechou, não há resumo — nem com receita ou conta prevista", () => {
    const lancamentos = [
      lancamento({ data: "2026-11-05", tipo: "receita", categoriaId: "salario" }),
      lancamento({ data: "2026-11-10", status: "previsto" }),
    ];
    expect(fecharOMes(lancamentos, [contaFixa({})], "2026-12")).toBeNull();
    expect(fecharOMes([], [], "2026-12")).toBeNull();
  });

  it("o mês anterior sem lançamento nenhum fica sem variação; com só previsto, o gasto dele é zero", () => {
    const novembro = lancamento({ data: "2026-11-10" });
    expect(fecharOMes([novembro], [], "2026-12")?.anteriorCentavos).toBeNull();
    const previstoDeOutubro = lancamento({ data: "2026-10-10", status: "previsto" });
    expect(fecharOMes([novembro, previstoDeOutubro], [], "2026-12")?.anteriorCentavos).toBe(0);
  });

  it("as contas fixas de gasto do mês novo, pelo vencimento; o dia 31 cai no último dia do mês", () => {
    const recorrencias = [
      contaFixa({ descricao: "Internet", dia: 31, valorCentavos: 9990 }),
      contaFixa({ descricao: "Aluguel", dia: 10, valorCentavos: 220000 }),
      contaFixa({ descricao: "Salário", dia: 5, tipo: "receita", categoriaId: "salario" }),
      contaFixa({ descricao: "Academia", dia: 10, valorCentavos: 12000 }),
    ];
    const fechamento = fecharOMes([lancamento({ data: "2027-01-15" })], recorrencias, "2027-02");
    expect(fechamento?.contasFixas.map(({ descricao, data, valorCentavos }) => [descricao, data, valorCentavos])).toEqual([
      ["Academia", "2027-02-10", 12000],
      ["Aluguel", "2027-02-10", 220000],
      ["Internet", "2027-02-28", 9990],
    ]);
  });

  it("na família de exemplo, os números são os do resumo.ts para o mês que fechou", () => {
    const exemplo = familiaDeExemplo("2026-12-01");
    const fechamento = fecharOMes(exemplo.lancamentos, exemplo.recorrencias, "2026-12");
    const novembro = resumir(exemplo.lancamentos.filter((item) => mesDe(item.data) === "2026-11"));
    const outubro = resumir(exemplo.lancamentos.filter((item) => mesDe(item.data) === "2026-10"));
    expect(fechamento?.despesasCentavos).toBe(novembro.despesasCentavos);
    expect(fechamento?.anteriorCentavos).toBe(outubro.despesasCentavos);
    expect(fechamento?.maiores).toEqual(novembro.porCategoria.slice(0, 3));
    expect(fechamento?.contasFixas.length).toBe(exemplo.recorrencias.filter((item) => item.tipo === "despesa").length);
  });
});
