import { describe, expect, it } from "vitest";
import type { Lancamento } from "@/lib/dados/repositorio";
import { sorteador } from "@/lib/sorteio";
import { agruparPorDia, resumir } from "./resumo";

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
    pagoPor: "ana",
    status: "pago",
    parcela: null,
    ...dados,
  };
}

describe("resumir", () => {
  it("mês sem lançamento: tudo zero", () => {
    expect(resumir([])).toEqual({
      despesasCentavos: 0,
      receitasCentavos: 0,
      saldoCentavos: 0,
      despesasPrevistasCentavos: 0,
      receitasPrevistasCentavos: 0,
      saldoPrevistoCentavos: 0,
      porCategoria: [],
      porPessoa: [],
    });
  });

  it("soma em centavos inteiros: 10 vezes R$ 0,10 dá R$ 1,00 exato", () => {
    const dezCentavos = Array.from({ length: 10 }, () => lancamento({ valorCentavos: 10 }));
    expect(resumir(dezCentavos).despesasCentavos).toBe(100);
  });

  it("saldo é o que entrou menos o que saiu", () => {
    const resumo = resumir([
      lancamento({ tipo: "receita", valorCentavos: 350_000, categoriaId: "salario" }),
      lancamento({ valorCentavos: 120_000 }),
      lancamento({ valorCentavos: 4_590 }),
    ]);
    expect(resumo).toMatchObject({
      receitasCentavos: 350_000,
      despesasCentavos: 124_590,
      saldoCentavos: 225_410,
    });
  });

  it("o saldo pode ser negativo: gastou mais do que entrou", () => {
    const resumo = resumir([
      lancamento({ tipo: "receita", valorCentavos: 100_000 }),
      lancamento({ valorCentavos: 100_001 }),
    ]);
    expect(resumo.saldoCentavos).toBe(-1);
  });

  it("o previsto fica fora do realizado; o saldo previsto soma os dois", () => {
    const resumo = resumir([
      lancamento({ tipo: "receita", valorCentavos: 300_000 }),
      lancamento({ valorCentavos: 120_000 }),
      // Uma conta fixa ainda não paga e um salário que ainda não caiu
      lancamento({ valorCentavos: 21_800, status: "previsto" }),
      lancamento({ tipo: "receita", valorCentavos: 420_000, status: "previsto" }),
    ]);
    expect(resumo).toMatchObject({
      receitasCentavos: 300_000,
      despesasCentavos: 120_000,
      saldoCentavos: 180_000,
      receitasPrevistasCentavos: 420_000,
      despesasPrevistasCentavos: 21_800,
      saldoPrevistoCentavos: 578_200,
    });
  });

  it("despesa prevista fica fora do total e aparece separada", () => {
    const resumo = resumir([
      lancamento({ valorCentavos: 5_000 }),
      lancamento({ valorCentavos: 21_800, status: "previsto", categoriaId: "contas" }),
    ]);
    expect(resumo.despesasCentavos).toBe(5_000);
    expect(resumo.despesasPrevistasCentavos).toBe(21_800);
    expect(resumo.porCategoria).toEqual([{ categoriaId: "mercado", totalCentavos: 5_000 }]);
  });

  it("agrupa por categoria e por pessoa, da maior para a menor", () => {
    const resumo = resumir([
      lancamento({ categoriaId: "delivery", valorCentavos: 5_000, pagoPor: "bia" }),
      lancamento({ categoriaId: "mercado", valorCentavos: 30_000, pagoPor: "ana" }),
      lancamento({ categoriaId: "delivery", valorCentavos: 7_000, pagoPor: "bia" }),
      lancamento({ categoriaId: "outros", valorCentavos: 2_000, pagoPor: null }),
    ]);
    expect(resumo.porCategoria).toEqual([
      { categoriaId: "mercado", totalCentavos: 30_000 },
      { categoriaId: "delivery", totalCentavos: 12_000 },
      { categoriaId: "outros", totalCentavos: 2_000 },
    ]);
    expect(resumo.porPessoa).toEqual([
      { membroId: "ana", totalCentavos: 30_000 },
      { membroId: "bia", totalCentavos: 12_000 },
      { membroId: null, totalCentavos: 2_000 },
    ]);
  });

  it("receita não entra no gasto por categoria nem por pessoa", () => {
    const resumo = resumir([lancamento({ tipo: "receita", valorCentavos: 100_000 })]);
    expect(resumo.porCategoria).toEqual([]);
    expect(resumo.porPessoa).toEqual([]);
  });
});

describe("agruparPorDia", () => {
  it("mês sem lançamento: nenhum dia", () => {
    expect(agruparPorDia([])).toEqual([]);
  });

  it("um grupo por dia, do mais recente para o mais antigo; dentro do dia, a ordem que veio", () => {
    const dia20a = lancamento({ data: "2026-11-20", valorCentavos: 5_000 });
    const dia20b = lancamento({ data: "2026-11-20", valorCentavos: 1_990 });
    const dia3 = lancamento({ data: "2026-11-03", valorCentavos: 12_000 });
    expect(agruparPorDia([dia20a, dia3, dia20b])).toEqual([
      { data: "2026-11-20", despesasCentavos: 6_990, lancamentos: [dia20a, dia20b] },
      { data: "2026-11-03", despesasCentavos: 12_000, lancamentos: [dia3] },
    ]);
  });

  it("o gasto do dia segue a regra do total: receita e despesa prevista aparecem, mas não somam", () => {
    const [dia] = agruparPorDia([
      lancamento({ valorCentavos: 5_000 }),
      lancamento({ tipo: "receita", valorCentavos: 350_000 }),
      lancamento({ status: "previsto", valorCentavos: 21_800 }),
    ]);
    expect(dia.despesasCentavos).toBe(5_000);
    expect(dia.lancamentos).toHaveLength(3);
  });
});

describe("os totais fecham entre si, centavo por centavo", () => {
  it.each([1, 2, 3, 42, 2026])("mês sorteado com a semente %i", (semente) => {
    const sorteio = sorteador(semente);
    const mes = Array.from({ length: 400 }, () =>
      lancamento({
        tipo: sorteio.um(["despesa", "despesa", "despesa", "receita"] as const),
        status: sorteio.um(["pago", "pago", "pago", "previsto"] as const),
        // Centavos quebrados de todo tipo, e de vez em quando um valor enorme
        valorCentavos: sorteio.inteiro(0, 20) === 0 ? sorteio.inteiro(1, 1_000_000_000) : sorteio.inteiro(1, 99_999),
        data: `2026-11-${String(sorteio.inteiro(1, 30)).padStart(2, "0")}`,
        categoriaId: sorteio.um(["mercado", "delivery", "saude", "transporte"]),
        pagoPor: sorteio.um(["ana", "bia", null]),
      }),
    );

    const resumo = resumir(mes);
    const dias = agruparPorDia(mes);
    const somar = (valores: number[]) => valores.reduce((total, valor) => total + valor, 0);
    const soma = (tipo: string, status: string) =>
      somar(mes.filter((l) => l.tipo === tipo && l.status === status).map((l) => l.valorCentavos));
    const despesasPagas = soma("despesa", "pago");

    expect(resumo.despesasCentavos).toBe(despesasPagas);
    // O saldo: entrou − saiu, o realizado separado do previsto
    expect(resumo.receitasCentavos).toBe(soma("receita", "pago"));
    expect(resumo.saldoCentavos).toBe(soma("receita", "pago") - despesasPagas);
    expect(resumo.receitasPrevistasCentavos).toBe(soma("receita", "previsto"));
    expect(resumo.despesasPrevistasCentavos).toBe(soma("despesa", "previsto"));
    expect(resumo.saldoPrevistoCentavos).toBe(
      soma("receita", "pago") + soma("receita", "previsto") - despesasPagas - soma("despesa", "previsto"),
    );
    expect(somar(dias.map((dia) => dia.despesasCentavos))).toBe(resumo.despesasCentavos);
    expect(somar(resumo.porCategoria.map((c) => c.totalCentavos))).toBe(resumo.despesasCentavos);
    expect(somar(resumo.porPessoa.map((p) => p.totalCentavos))).toBe(resumo.despesasCentavos);
    // Nenhum lançamento some nem se repete na lista por dia
    expect(dias.flatMap((dia) => dia.lancamentos.map((l) => l.id)).sort()).toEqual(mes.map((l) => l.id).sort());
  });
});
