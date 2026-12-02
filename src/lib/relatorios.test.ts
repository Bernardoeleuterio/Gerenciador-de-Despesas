import { describe, expect, it } from "vitest";
import type { Lancamento } from "@/lib/dados/repositorio";
import { sorteador } from "@/lib/sorteio";
import { escalaDoEixo, fraseDaVariacao, mesesDaEvolucao, periodoDoRelatorio, rotuloDaMarca } from "./relatorios";

function noDia(data: string): Lancamento {
  return {
    id: data,
    tipo: "despesa",
    valorCentavos: 1000,
    data,
    descricao: "teste",
    categoriaId: "mercado",
    contaId: null,
    pagoPor: null,
    status: "pago",
    parcela: null,
    tags: [],
  };
}

describe("o período do relatório", () => {
  it("a evolução termina no mês de hoje; busca os doze meses dela", () => {
    expect(periodoDoRelatorio("2026-12", "2026-12")).toEqual({
      fimDaEvolucao: "2026-12",
      buscarDe: "2026-01-01",
      buscarAte: "2026-12-31",
    });
    // Escolher outro mês dentro dela não a mexe
    expect(periodoDoRelatorio("2026-03", "2026-12").fimDaEvolucao).toBe("2026-12");
  });

  it("o primeiro mês da evolução busca também o mês antes, o da comparação", () => {
    expect(periodoDoRelatorio("2026-01", "2026-12")).toEqual({
      fimDaEvolucao: "2026-12",
      buscarDe: "2025-12-01",
      buscarAte: "2026-12-31",
    });
  });

  it("um mês de antes da evolução, ou do futuro, vira o fim dela", () => {
    expect(periodoDoRelatorio("2025-06", "2026-12")).toEqual({
      fimDaEvolucao: "2025-06",
      buscarDe: "2024-07-01",
      buscarAte: "2025-06-30",
    });
    expect(periodoDoRelatorio("2027-02", "2026-12")).toMatchObject({ fimDaEvolucao: "2027-02", buscarAte: "2027-02-28" });
  });
});

describe("os meses da evolução", () => {
  it("do primeiro com lançamento até o fim, nos doze", () => {
    const lancamentos = ["2026-03-10", "2026-07-01", "2026-12-02"].map(noDia);
    expect(mesesDaEvolucao(lancamentos, "2026-12")).toEqual([
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
  });

  it("pelo menos seis, mesmo com um mês só de lançamentos; no máximo doze", () => {
    expect(mesesDaEvolucao([noDia("2026-12-01")], "2026-12")).toEqual([
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    const umAno = mesesDaEvolucao([noDia("2026-01-15"), noDia("2026-12-01")], "2026-12");
    expect(umAno).toHaveLength(12);
    expect(umAno[0]).toBe("2026-01");
    // O que vem de antes dos doze meses não alonga a evolução
    expect(mesesDaEvolucao([noDia("2025-02-01"), noDia("2026-12-01")], "2026-12")).toHaveLength(6);
  });
});

describe("a escala do eixo", () => {
  it("marcas redondas, com o teto logo acima do maior", () => {
    expect(escalaDoEixo(813_094)).toEqual({
      tetoCentavos: 1_000_000,
      marcas: [0, 250_000, 500_000, 750_000, 1_000_000],
    });
    expect(escalaDoEixo(600_000)).toEqual({ tetoCentavos: 600_000, marcas: [0, 200_000, 400_000, 600_000] });
    expect(escalaDoEixo(0).tetoCentavos).toBeGreaterThan(0);
  });

  it("o teto nunca fica abaixo do maior, e as marcas sobem em passos iguais", () => {
    const sorteio = sorteador(7);
    for (let vez = 0; vez < 2_000; vez++) {
      const maior = sorteio.inteiro(1, 100_000_000);
      const { tetoCentavos, marcas } = escalaDoEixo(maior);
      expect(tetoCentavos, String(maior)).toBeGreaterThanOrEqual(maior);
      expect(marcas.length, String(maior)).toBeGreaterThanOrEqual(2);
      expect(marcas.length, String(maior)).toBeLessThanOrEqual(6);
      const passo = marcas[1] - marcas[0];
      expect(marcas.every((marca, i) => marca === Math.round(i * passo)), String(maior)).toBe(true);
    }
  });

  it("rótulos por extenso abaixo de 10 mil e compactos acima, um estilo só no eixo", () => {
    expect([0, 250_000, 500_000, 750_000].map((marca) => rotuloDaMarca(marca, 750_000))).toEqual([
      "0",
      "2.500",
      "5.000",
      "7.500",
    ]);
    expect([0, 250_000, 1_000_000, 1_250_000].map((marca) => rotuloDaMarca(marca, 1_250_000))).toEqual([
      "0",
      "2,5 mil",
      "10 mil",
      "12,5 mil",
    ]);
  });
});

describe("a frase da variação", () => {
  /** Sem o espaço que não quebra do R$, para comparar com texto digitado. */
  const frase = (...args: Parameters<typeof fraseDaVariacao>) => fraseDaVariacao(...args).replace(/\u00a0/g, " ");

  it("a diferença em reais e em porcentagem, para mais e para menos", () => {
    expect(frase(10000, 8000, "em outubro")).toBe("R$ 20,00 a mais que em outubro (+25%).");
    expect(frase(6000, 8000, "em outubro")).toBe("R$ 20,00 a menos que em outubro (−25%).");
  });

  it("igual, ou sem nada antes (sem porcentagem)", () => {
    expect(frase(8000, 8000, "em outubro")).toBe("O mesmo que em outubro.");
    expect(frase(10000, 0, "em outubro")).toBe("R$ 100,00 a mais que em outubro.");
  });

  it("no mês que não acabou, até hoje", () => {
    expect(frase(10000, 8000, "até o dia 16 de novembro", true)).toBe(
      "Até hoje, R$ 20,00 a mais que até o dia 16 de novembro (+25%).",
    );
    expect(frase(8000, 8000, "até o dia 16 de novembro", true)).toBe("Até hoje, o mesmo que até o dia 16 de novembro.");
  });
});
