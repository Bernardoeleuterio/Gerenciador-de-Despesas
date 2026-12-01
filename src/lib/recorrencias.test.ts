import { describe, expect, it } from "vitest";
import { quandoVence, todoDia, vencimentoNoMes } from "./recorrencias";

describe("vencimentoNoMes", () => {
  it("cai no dia; num mês mais curto, no último dia dele", () => {
    expect(vencimentoNoMes("2026-12", 10)).toBe("2026-12-10");
    expect(vencimentoNoMes("2026-12", 1)).toBe("2026-12-01");
    expect(vencimentoNoMes("2026-11", 31)).toBe("2026-11-30");
    expect(vencimentoNoMes("2027-02", 30)).toBe("2027-02-28");
    expect(vencimentoNoMes("2028-02", 31)).toBe("2028-02-29");
  });
});

describe("todoDia", () => {
  it("de 29 a 31, avisa do mês curto", () => {
    expect(todoDia({ dia: 10 })).toBe("Todo dia 10");
    expect(todoDia({ dia: 28 })).toBe("Todo dia 28");
    expect(todoDia({ dia: 31 })).toBe("Todo dia 31 (ou o último do mês)");
  });
});

describe("quandoVence", () => {
  const HOJE = "2026-12-10";
  const conta = (data: string) => quandoVence({ data, tipo: "despesa" }, HOJE);
  const receita = (data: string) => quandoVence({ data, tipo: "receita" }, HOJE);

  it("a conta a pagar: hoje e amanhã pedem atenção; vencida também", () => {
    expect(conta("2026-12-10")).toEqual({ texto: "Vence hoje", urgencia: "hoje" });
    expect(conta("2026-12-11")).toEqual({ texto: "Vence amanhã", urgencia: "amanha" });
    expect(conta("2026-12-07")).toEqual({ texto: "Venceu dia 7", urgencia: "venceu" });
    expect(conta("2026-12-20")).toEqual({ texto: "Vence dia 20", urgencia: null });
  });

  it("de outro mês, o dia vai com o mês", () => {
    expect(conta("2026-11-28")).toEqual({ texto: "Venceu em 28/11", urgencia: "venceu" });
    // Amanhã é dia 1º do mês seguinte
    expect(quandoVence({ data: "2027-01-01", tipo: "despesa" }, "2026-12-31")).toEqual({
      texto: "Vence amanhã",
      urgencia: "amanha",
    });
  });

  it("a receita prevista não tem urgência", () => {
    expect(receita("2026-12-10")).toEqual({ texto: "Previsto para hoje", urgencia: null });
    expect(receita("2026-12-11")).toEqual({ texto: "Previsto para amanhã", urgencia: null });
    expect(receita("2026-12-05")).toEqual({ texto: "Era para o dia 5", urgencia: null });
    expect(receita("2026-12-15")).toEqual({ texto: "Previsto para o dia 15", urgencia: null });
    expect(receita("2026-11-05")).toEqual({ texto: "Era para 5/11", urgencia: null });
  });
});
