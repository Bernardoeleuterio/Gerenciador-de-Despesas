import { describe, expect, it } from "vitest";
import { familiaDeExemplo, TAG_DA_VIAGEM } from "@/lib/dados/exemplo";
import type { Lancamento } from "@/lib/dados/repositorio";
import { buscar, entenderConsulta, periodoDoAtalho, tagsEmUso, temCriterio } from "./busca";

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

describe("entenderConsulta", () => {
  it("separa as palavras (minúsculas, sem acento) das #tags", () => {
    expect(entenderConsulta("  Pousada #Viagem_Praia  Farmácia #viagem-praia ")).toEqual({
      palavras: ["pousada", "farmacia"],
      tags: ["viagem-praia"],
    });
    expect(entenderConsulta("")).toEqual({ palavras: [], tags: [] });
  });
});

describe("buscar", () => {
  const pousada = lancamento({ descricao: "Pousada do Sol", categoriaId: "lazer", data: "2026-07-10", tags: ["viagem-praia"] });
  const pedagio = lancamento({ descricao: "pedágio", categoriaId: "transporte", data: "2026-07-10", tags: ["viagem-praia"], contaId: "cartao" });
  const farmacia = lancamento({ descricao: "farmácia", categoriaId: "saude", data: "2026-07-12", tags: ["viagem-praia", "ferias"], pagoPor: "ana" });
  const padaria = lancamento({ descricao: "padaria", data: "2026-11-02", pagoPor: "ana", contaId: "pix" });
  const todos = [padaria, farmacia, pedagio, pousada];

  it("a viagem numa busca só: a #tag junta categorias diferentes", () => {
    expect(buscar(todos, { texto: "#viagem-praia" })).toEqual([farmacia, pedagio, pousada]);
    // Duas tags: precisa das duas
    expect(buscar(todos, { texto: "#viagem-praia #ferias" })).toEqual([farmacia]);
    expect(buscar(todos, { texto: "#natal" })).toEqual([]);
  });

  it("palavras sem diferença de acento nem de maiúscula; todas têm de aparecer", () => {
    expect(buscar(todos, { texto: "PEDAGIO" })).toEqual([pedagio]);
    expect(buscar(todos, { texto: "pousada sol" })).toEqual([pousada]);
    expect(buscar(todos, { texto: "pousada chuva" })).toEqual([]);
    // A palavra também acha a tag que a contém
    expect(buscar(todos, { texto: "praia" })).toEqual([farmacia, pedagio, pousada]);
  });

  it("filtra por categoria, quem pagou (ou ninguém) e conta (ou sem conta)", () => {
    expect(buscar(todos, { texto: "", categoriaId: "transporte" })).toEqual([pedagio]);
    expect(buscar(todos, { texto: "", pagoPor: "ana" })).toEqual([padaria, farmacia]);
    expect(buscar(todos, { texto: "", pagoPor: null })).toEqual([pedagio, pousada]);
    expect(buscar(todos, { texto: "", contaId: null })).toEqual([farmacia, pousada]);
    expect(buscar(todos, { texto: "#viagem-praia", contaId: "cartao" })).toEqual([pedagio]);
  });

  it("filtra pelo período, os dois dias inclusive", () => {
    expect(buscar(todos, { texto: "", de: "2026-07-10", ate: "2026-07-11" })).toEqual([pedagio, pousada]);
    expect(buscar(todos, { texto: "", de: "2026-07-12" })).toEqual([padaria, farmacia]);
    expect(buscar(todos, { texto: "", ate: "2026-07-09" })).toEqual([]);
  });

  it("sem texto e sem filtro, não há critério", () => {
    expect(temCriterio({ texto: "  " })).toBe(false);
    expect(temCriterio({ texto: "#" })).toBe(false);
    expect(temCriterio({ texto: "pix" })).toBe(true);
    expect(temCriterio({ texto: "", pagoPor: null })).toBe(true);
    expect(temCriterio({ texto: "", de: "2026-01-01" })).toBe(true);
  });

  it("na família de exemplo, a viagem de julho: sete gastos de quatro categorias", () => {
    const exemplo = familiaDeExemplo("2026-11-28");
    const daViagem = buscar(exemplo.lancamentos, { texto: `#${TAG_DA_VIAGEM}` });
    expect(daViagem).toHaveLength(7);
    expect(new Set(daViagem.map((l) => l.categoriaId)).size).toBe(4);
    expect(tagsEmUso(exemplo.lancamentos)).toEqual([{ tag: TAG_DA_VIAGEM, quantos: 7 }]);
  });
});

describe("tagsEmUso", () => {
  it("da mais usada para a menos usada; no empate, em ordem alfabética", () => {
    const lista = [
      lancamento({ tags: ["reforma"] }),
      lancamento({ tags: ["viagem", "reforma"] }),
      lancamento({ tags: ["festa"] }),
      lancamento({ tags: ["viagem"] }),
      lancamento({ tags: ["reforma"] }),
    ];
    expect(tagsEmUso(lista)).toEqual([
      { tag: "reforma", quantos: 3 },
      { tag: "viagem", quantos: 2 },
      { tag: "festa", quantos: 1 },
    ]);
  });
});

describe("periodoDoAtalho", () => {
  it("os meses vão inteiros, também o de hoje; os últimos 3 contam o de hoje", () => {
    const hoje = "2026-12-02";
    expect(periodoDoAtalho("tudo", hoje)).toEqual({});
    expect(periodoDoAtalho("este-mes", hoje)).toEqual({ de: "2026-12-01", ate: "2026-12-31" });
    expect(periodoDoAtalho("mes-passado", hoje)).toEqual({ de: "2026-11-01", ate: "2026-11-30" });
    expect(periodoDoAtalho("ultimos-3-meses", hoje)).toEqual({ de: "2026-10-01", ate: "2026-12-31" });
    expect(periodoDoAtalho("este-ano", hoje)).toEqual({ de: "2026-01-01", ate: "2026-12-31" });
  });

  it("em janeiro, o mês passado e os últimos 3 meses voltam para o ano anterior", () => {
    expect(periodoDoAtalho("mes-passado", "2027-01-15")).toEqual({ de: "2026-12-01", ate: "2026-12-31" });
    expect(periodoDoAtalho("ultimos-3-meses", "2027-01-15")).toEqual({ de: "2026-11-01", ate: "2027-01-31" });
  });
});
