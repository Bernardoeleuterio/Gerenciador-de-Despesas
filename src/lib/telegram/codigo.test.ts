import { describe, expect, it } from "vitest";
import { codigoSeparado, codigoVenceu, comandoDeVincular, horaDeSaoPaulo } from "./codigo";

describe("o código na tela", () => {
  it("em dois blocos de três, e o comando para o bot", () => {
    expect(codigoSeparado("012345")).toBe("012 345");
    expect(comandoDeVincular("012345")).toBe("/vincular 012345");
  });

  it("vence na hora marcada", () => {
    const expiraEm = "2026-12-02T13:10:00.000Z";
    expect(codigoVenceu(expiraEm, new Date("2026-12-02T13:09:59Z"))).toBe(false);
    expect(codigoVenceu(expiraEm, new Date("2026-12-02T13:10:00Z"))).toBe(true);
  });

  it("a hora é a de São Paulo", () => {
    expect(horaDeSaoPaulo("2026-12-02T13:10:00.000Z")).toBe("10:10");
  });
});
