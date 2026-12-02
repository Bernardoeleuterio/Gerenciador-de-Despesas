import { describe, expect, it } from "vitest";
import type { Lancamento } from "@/lib/dados/repositorio";
import { sorteador } from "@/lib/sorteio";
import { agruparPorDia, agruparPorSemana, gastoPorMes, resumir } from "./resumo";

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
    tags: [],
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
      porConta: [],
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

describe("por conta, por mês e por semana", () => {
  it("o gasto por conta ou cartão, da maior para a menor; sem conta também conta", () => {
    const resumo = resumir([
      lancamento({ contaId: "pix", valorCentavos: 3_000 }),
      lancamento({ contaId: "cartao", valorCentavos: 8_000 }),
      lancamento({ contaId: null, valorCentavos: 1_000 }),
      lancamento({ contaId: "pix", valorCentavos: 2_000 }),
      lancamento({ contaId: "cartao", tipo: "receita", valorCentavos: 9_000 }),
      lancamento({ contaId: "pix", status: "previsto", valorCentavos: 9_000 }),
    ]);
    expect(resumo.porConta).toEqual([
      { contaId: "cartao", totalCentavos: 8_000 },
      { contaId: "pix", totalCentavos: 5_000 },
      { contaId: null, totalCentavos: 1_000 },
    ]);
  });

  it("o gasto de cada mês, na ordem pedida, é o do resumir() do mês; mês sem nada dá zero", () => {
    const lancamentos = [
      lancamento({ data: "2026-10-05", valorCentavos: 1_000 }),
      lancamento({ data: "2026-11-05", valorCentavos: 2_000 }),
      lancamento({ data: "2026-11-30", valorCentavos: 3_000 }),
      lancamento({ data: "2026-11-30", tipo: "receita", valorCentavos: 9_000 }),
    ];
    expect(gastoPorMes(lancamentos, ["2026-09", "2026-10", "2026-11"])).toEqual([
      { mes: "2026-09", despesasCentavos: 0 },
      { mes: "2026-10", despesasCentavos: 1_000 },
      { mes: "2026-11", despesasCentavos: 5_000 },
    ]);
  });

  it("as semanas vão de segunda a domingo, cortadas no começo e no fim do mês", () => {
    // Dezembro de 2026 começa numa terça e acaba numa quinta
    const semanas = agruparPorSemana([], "2026-12", "2027-01-15");
    expect(semanas.map((semana) => [semana.inicio, semana.fim])).toEqual([
      ["2026-12-01", "2026-12-06"],
      ["2026-12-07", "2026-12-13"],
      ["2026-12-14", "2026-12-20"],
      ["2026-12-21", "2026-12-27"],
      ["2026-12-28", "2026-12-31"],
    ]);
    // Fevereiro de 2027 começa numa segunda: quatro semanas inteiras
    expect(agruparPorSemana([], "2027-02", "2027-03-01").map((semana) => semana.inicio)).toEqual([
      "2027-02-01",
      "2027-02-08",
      "2027-02-15",
      "2027-02-22",
    ]);
    // Novembro de 2026 acaba numa segunda: a última semana tem um dia só
    expect(agruparPorSemana([], "2026-11", "2026-12-15").at(-1)).toMatchObject({ inicio: "2026-11-30", fim: "2026-11-30" });
  });

  it("cada semana se compara com os mesmos dias uma semana antes; a de hoje, só até hoje; a que não começou, não", () => {
    const lancamentos = [
      lancamento({ data: "2026-11-24", valorCentavos: 1_000 }), // terça antes do mês: compara com a 1ª semana
      lancamento({ data: "2026-11-30", valorCentavos: 9_999 }), // segunda: fora dos mesmos dias da 1ª semana
      lancamento({ data: "2026-12-01", valorCentavos: 2_000 }),
      lancamento({ data: "2026-12-06", valorCentavos: 500 }),
      lancamento({ data: "2026-12-07", valorCentavos: 4_000 }),
      lancamento({ data: "2026-12-10", valorCentavos: 700 }), // depois de hoje: está na semana, não na comparação
      lancamento({ data: "2026-12-23", valorCentavos: 6_000 }), // uma parcela que já está lá
      lancamento({ data: "2026-12-02", tipo: "receita", valorCentavos: 50_000 }),
      lancamento({ data: "2026-12-03", status: "previsto", valorCentavos: 50_000 }),
    ];
    const [primeira, segunda, terceira, quarta] = agruparPorSemana(lancamentos, "2026-12", "2026-12-08");
    expect(primeira).toMatchObject({
      despesasCentavos: 2_500,
      comparacao: { ate: "2026-12-06", estaCentavos: 2_500, anteriorCentavos: 1_000 },
    });
    expect(segunda).toMatchObject({
      despesasCentavos: 4_700,
      comparacao: { ate: "2026-12-08", estaCentavos: 4_000, anteriorCentavos: 9_999 + 2_000 },
    });
    expect(terceira.comparacao).toBeNull();
    expect(quarta).toMatchObject({ despesasCentavos: 6_000, comparacao: null });
    // Os dias da semana só com gasto, do mais recente para o mais antigo
    expect(primeira.dias.map((dia) => dia.data)).toEqual(["2026-12-06", "2026-12-01"]);
  });

  it("as semanas somam o gasto do mês, sorteando meses inteiros", () => {
    const sorteio = sorteador(31);
    for (let vez = 0; vez < 50; vez++) {
      const mes = `202${sorteio.inteiro(5, 8)}-${String(sorteio.inteiro(1, 12)).padStart(2, "0")}`;
      const lancamentos = Array.from({ length: sorteio.inteiro(0, 60) }, () =>
        lancamento({
          data: `${mes}-${String(sorteio.inteiro(1, 28)).padStart(2, "0")}`,
          valorCentavos: sorteio.inteiro(1, 500_000),
          tipo: sorteio.chance(0.2) ? "receita" : "despesa",
          status: sorteio.chance(0.1) ? "previsto" : "pago",
        }),
      );
      const semanas = agruparPorSemana(lancamentos, mes, `${mes}-15`);
      const soma = semanas.reduce((total, semana) => total + semana.despesasCentavos, 0);
      expect(soma, mes).toBe(resumir(lancamentos).despesasCentavos);
      const dosDias = semanas.flatMap((semana) => semana.dias).reduce((total, dia) => total + dia.despesasCentavos, 0);
      expect(dosDias, mes).toBe(soma);
    }
  });
});
