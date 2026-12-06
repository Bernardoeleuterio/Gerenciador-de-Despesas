import { describe, expect, it } from "vitest";
import { familiaDeExemplo } from "@/lib/dados/exemplo";
import type { Lancamento, Recorrencia } from "@/lib/dados/repositorio";
import {
  MINIMO_MESES_SERIE_TEMPORAL,
  avaliarPrevisoesDoDia15,
  projetarMesSimples,
  projetarSerieTemporal,
} from "./previsao";

function gasto(data: string, valorCentavos: number, extra: Partial<Lancamento> = {}): Lancamento {
  return {
    id: crypto.randomUUID(),
    tipo: "despesa",
    valorCentavos,
    data,
    descricao: "teste",
    categoriaId: "cat-1",
    contaId: null,
    pagoPor: null,
    status: "pago",
    parcela: null,
    tags: [],
    ...extra,
  };
}

function fixa(dia: number, valorCentavos: number, descricao = "Aluguel"): Recorrencia {
  return {
    id: crypto.randomUUID(),
    tipo: "despesa",
    descricao,
    valorCentavos,
    dia,
    categoriaId: "cat-1",
    contaId: null,
    pagoPor: null,
  };
}

describe("projeção simples do mês", () => {
  it("projeta só os gastos variáveis pelo ritmo diário e soma com contas fixas e parcelas futuras", () => {
    // Novembro tem 30 dias; estamos no dia 15 (faltam 15 dias)
    const recorrencias = [fixa(10, 200_000, "Aluguel"), fixa(20, 20_000, "Luz")];
    const lancamentos = [
      // Aluguel pago no dia 10 (conta fixa já vencida: não se multiplica!)
      gasto("2026-11-10", 200_000, { descricao: "Aluguel" }),
      // Gastos variáveis até o dia 15: R$ 1.500,00 → R$ 100/dia → mais R$ 1.500 nos 15 dias restantes
      gasto("2026-11-05", 70_000, { descricao: "Mercado" }),
      gasto("2026-11-12", 80_000, { descricao: "Mercado" }),
      // Conta fixa ainda prevista para o dia 20: R$ 200,00
      gasto("2026-11-20", 20_000, { descricao: "Luz", status: "previsto" }),
      // Parcela futura já lançada no mês para o dia 25: R$ 100,00
      gasto("2026-11-25", 10_000, {
        descricao: "Geladeira",
        parcela: { parcelamentoId: "p1", numero: 2, total: 10 },
      }),
      // Receita não entra na projeção de gastos
      gasto("2026-11-05", 500_000, { tipo: "receita", descricao: "Salário" }),
    ];

    const projecao = projetarMesSimples(lancamentos, recorrencias, "2026-11", "2026-11-15");
    expect(projecao).not.toBeNull();
    expect(projecao).toMatchObject({
      dia: 15,
      dias: 30,
      pagosAteHojeCentavos: 350_000,
      fixasPagasAteHojeCentavos: 200_000,
      variaveisAteHojeCentavos: 150_000,
      ritmoDiarioCentavos: 10_000,
      variaveisRestantesCentavos: 150_000,
      parcelasFuturasCentavos: 10_000,
      fixasPrevistasCentavos: 20_000,
      // 3500 pagos + 100 parcela futura + 200 fixa prevista + 1500 variáveis restantes = R$ 5.300,00
      totalProjetadoCentavos: 530_000,
    });
  });

  it("no último dia do mês, não projeta dias restantes; em mês vazio ou outro mês, devolve null", () => {
    expect(projetarMesSimples([], [], "2026-11", "2026-11-15")).toBeNull();
    expect(projetarMesSimples([gasto("2026-11-10", 10_000)], [], "2026-11", "2026-12-01")).toBeNull();

    const fim = projetarMesSimples([gasto("2026-11-10", 50_000)], [], "2026-11", "2026-11-30");
    expect(fim?.variaveisRestantesCentavos).toBe(0);
    expect(fim?.totalProjetadoCentavos).toBe(50_000);
  });
});

describe("modelo de série temporal (6+ meses)", () => {
  it("só ativa com pelo menos 6 meses fechados de histórico", () => {
    const cinco = Array.from({ length: MINIMO_MESES_SERIE_TEMPORAL - 1 }, (_, i) => ({
      mes: `2026-0${i + 1}`,
      fechamentoCentavos: 500_000,
      ateOCorteCentavos: 250_000,
    }));
    expect(
      projetarSerieTemporal(cinco, { dia: 15, dias: 30, ateOCorteAtualCentavos: 250_000, pisoCentavos: 250_000 }),
    ).toBeNull();

    const seis = [...cinco, { mes: "2026-06", fechamentoCentavos: 500_000, ateOCorteCentavos: 250_000 }];
    const previsto = projetarSerieTemporal(seis, {
      dia: 15,
      dias: 30,
      ateOCorteAtualCentavos: 250_000,
      pisoCentavos: 250_000,
    });
    expect(previsto).toBe(500_000);
  });

  it("nunca prevê abaixo do piso já realizado + previsto", () => {
    const seis = Array.from({ length: 6 }, (_, i) => ({
      mes: `2026-0${i + 1}`,
      fechamentoCentavos: 400_000,
      ateOCorteCentavos: 200_000,
    }));
    const previsto = projetarSerieTemporal(seis, {
      dia: 20,
      dias: 30,
      ateOCorteAtualCentavos: 550_000,
      pisoCentavos: 600_000,
    });
    expect(previsto).toBeGreaterThanOrEqual(600_000);
  });
});

describe("registro do erro do dia 15 mês a mês e walk-forward sem vazamento", () => {
  function montarMeses(meses: string[], extraFimDoUltimo = 0): Lancamento[] {
    const lista: Lancamento[] = [];
    for (let i = 0; i < meses.length; i++) {
      const m = meses[i];
      lista.push(
        gasto(`${m}-10`, 200_000, { descricao: "Aluguel" }),
        gasto(`${m}-08`, 100_000, { descricao: "Mercado 1" }),
        gasto(`${m}-22`, 100_000 + (i === meses.length - 1 ? extraFimDoUltimo : 0), { descricao: "Mercado 2" }),
      );
    }
    return lista;
  }

  it("registra o erro do dia 15 mês a mês e ativa o comparativo com série temporal a partir do 7º mês", () => {
    const meses = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
    const lancamentos = [...montarMeses(meses), gasto("2026-12-05", 100_000, { descricao: "Mercado" })];
    const recorrencias = [fixa(10, 200_000, "Aluguel")];

    const avaliacao = avaliarPrevisoesDoDia15(lancamentos, recorrencias, "2026-12-10");
    expect(avaliacao.mesesFechados).toBe(8);
    expect(avaliacao.registros).toHaveLength(8);
    // Ordem do mais recente para o mais antigo
    expect(avaliacao.registros[0].mes).toBe("2026-11");
    expect(avaliacao.registros[7].mes).toBe("2026-04");

    // 7º e 8º meses (outubro e novembro) já tinham 6+ meses anteriores → têm série temporal
    expect(avaliacao.registros[0].previstoSerieTemporalCentavos).not.toBeNull();
    expect(avaliacao.registros[1].previstoSerieTemporalCentavos).not.toBeNull();
    // 6 primeiros não tinham 6 meses anteriores
    expect(avaliacao.registros[2].previstoSerieTemporalCentavos).toBeNull();

    expect(avaliacao.metricasSimples?.meses).toBe(8);
    expect(avaliacao.comparativoSerieTemporal?.simples.meses).toBe(2);
    expect(avaliacao.comparativoSerieTemporal?.serieTemporal.meses).toBe(2);
    expect(avaliacao.atualSimples).not.toBeNull();
    expect(avaliacao.atualSerieTemporalCentavos).not.toBeNull();
  });

  it("anti-vazamento: mudar um gasto variável depois do dia 15 não altera a previsão feita no dia 15", () => {
    const meses = ["2026-10", "2026-11"];
    const recorrencias = [fixa(10, 200_000, "Aluguel")];
    const base = avaliarPrevisoesDoDia15(montarMeses(meses, 0), recorrencias, "2026-12-10");
    const alterado = avaliarPrevisoesDoDia15(montarMeses(meses, 150_000), recorrencias, "2026-12-10");

    // Fechamento real de novembro aumentou em R$ 1.500,00, mas a previsão do dia 15 é idêntica
    expect(alterado.registros[0].fechamentoRealCentavos).toBe(base.registros[0].fechamentoRealCentavos + 150_000);
    expect(alterado.registros[0].previstoSimplesCentavos).toBe(base.registros[0].previstoSimplesCentavos);
    expect(alterado.registros[0].erroSimplesCentavos).toBe(base.registros[0].erroSimplesCentavos - 150_000);
  });

  it("gera registros coerentes na família de exemplo da demo", () => {
    const exemplo = familiaDeExemplo("2026-12-11");
    const avaliacao = avaliarPrevisoesDoDia15(exemplo.lancamentos, exemplo.recorrencias, "2026-12-11");
    expect(avaliacao.mesesFechados).toBeGreaterThanOrEqual(5);
    expect(avaliacao.atualSimples).not.toBeNull();
    expect(avaliacao.metricasSimples).not.toBeNull();
  });
});
