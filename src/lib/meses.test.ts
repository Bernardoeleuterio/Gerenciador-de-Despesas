import { describe, expect, it } from "vitest";
import { mesAnterior, mesDe, mesSeguinte } from "./meses";

describe("meses", () => {
  it("o mês de um dia", () => {
    expect(mesDe("2026-11-25")).toBe("2026-11");
  });

  it("anterior e seguinte, inclusive na virada do ano", () => {
    expect(mesAnterior("2026-11")).toBe("2026-10");
    expect(mesAnterior("2026-01")).toBe("2025-12");
    expect(mesSeguinte("2026-11")).toBe("2026-12");
    expect(mesSeguinte("2026-12")).toBe("2027-01");
  });

  it("ir e voltar dá no mesmo mês", () => {
    let mes = "2026-11";
    for (let i = 0; i < 30; i++) mes = mesAnterior(mes);
    expect(mes).toBe("2024-05");
    for (let i = 0; i < 30; i++) mes = mesSeguinte(mes);
    expect(mes).toBe("2026-11");
  });
});
