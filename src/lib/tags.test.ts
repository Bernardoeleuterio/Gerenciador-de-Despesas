import { describe, expect, it } from "vitest";
import { escreverTags, FORMA_DA_TAG, lerTags, normalizarTag, tagDoTexto } from "./tags";

describe("normalizarTag", () => {
  it("minúscula, sem acento, com hífen no lugar do resto", () => {
    expect(normalizarTag("#Viagem Praia")).toBe("viagem-praia");
    expect(normalizarTag("São_João")).toBe("sao-joao");
    expect(normalizarTag("natal 2026!")).toBe("natal-2026");
    expect(normalizarTag("--praia--sul--")).toBe("praia-sul");
  });

  it("sem letra nem número, não é tag", () => {
    expect(normalizarTag("#")).toBe("");
    expect(normalizarTag("!!!")).toBe("");
  });

  it("o que sai sempre tem a forma que o banco aceita", () => {
    for (const texto of ["#Viagem Praia", "São_João", "a-b-c", "ÇÃO", "x1 y2"]) {
      expect(normalizarTag(texto)).toMatch(FORMA_DA_TAG);
    }
  });
});

describe("as tags que a tela propõe", () => {
  it("comprida demais, a tag é cortada sem hífen no fim", () => {
    const tag = tagDoTexto(`${"a".repeat(39)}-bcd`);
    expect(tag).toBe("a".repeat(39));
    expect(tag.length).toBeLessThanOrEqual(40);
  });

  it("do campo da edição: separadas por espaço, vírgula ou #, sem repetir, até dez", () => {
    expect(lerTags("#viagem-praia #Férias")).toEqual(["viagem-praia", "ferias"]);
    expect(lerTags("viagem-praia, ferias; viagem-praia")).toEqual(["viagem-praia", "ferias"]);
    expect(lerTags("  ")).toEqual([]);
    expect(lerTags(Array.from({ length: 12 }, (_, i) => `#t${i}`).join(" "))).toHaveLength(10);
  });

  it("escritas com o #, como a tela mostra", () => {
    expect(escreverTags(["viagem-praia", "ferias"])).toBe("#viagem-praia #ferias");
    expect(escreverTags([])).toBe("");
  });
});
