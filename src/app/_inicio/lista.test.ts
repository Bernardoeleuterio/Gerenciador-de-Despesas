import { describe, expect, it } from "vitest";
import type { Lancamento } from "@/lib/dados";
import { colocarNaLista, comoEra, oQueMudou } from "./lista";

let proximo = 0;
function lancamento(mudancas: Partial<Lancamento> = {}): Lancamento {
  proximo += 1;
  return {
    id: `l${proximo}`,
    tipo: "despesa",
    valorCentavos: 5_000,
    data: "2026-11-20",
    descricao: "mercado",
    categoriaId: "mercado",
    contaId: null,
    pagoPor: "ana",
    status: "pago",
    parcela: null,
    tags: [],
    ...mudancas,
  };
}

const ids = (lista: Lancamento[]) => lista.map((item) => item.id);

describe("colocarNaLista", () => {
  const dia25 = lancamento({ data: "2026-11-25" });
  const dia20a = lancamento({ data: "2026-11-20" });
  const dia20b = lancamento({ data: "2026-11-20" });
  const dia3 = lancamento({ data: "2026-11-03" });
  const lista = [dia25, dia20a, dia20b, dia3];

  it("o novo entra no dia dele, em cima dos que já estavam", () => {
    const novo = lancamento({ data: "2026-11-20" });
    expect(ids(colocarNaLista(lista, novo, "2026-11"))).toEqual([dia25.id, novo.id, dia20a.id, dia20b.id, dia3.id]);
  });

  it("o alterado fica onde estava; se mudou de dia, vai para o dia novo", () => {
    const maisCaro = { ...dia20b, valorCentavos: 9_990 };
    const depois = colocarNaLista(lista, maisCaro, "2026-11");
    expect(ids(depois)).toEqual(ids(lista));
    expect(depois[2].valorCentavos).toBe(9_990);

    const outroDia = { ...dia20a, data: "2026-11-01" };
    expect(ids(colocarNaLista(lista, outroDia, "2026-11"))).toEqual([dia25.id, dia20b.id, dia3.id, dia20a.id]);
  });

  it("se agora é de outro mês, sai da lista; se nunca foi deste, nem entra", () => {
    expect(ids(colocarNaLista(lista, { ...dia3, data: "2026-10-31" }, "2026-11"))).toEqual([
      dia25.id,
      dia20a.id,
      dia20b.id,
    ]);
    expect(ids(colocarNaLista(lista, lancamento({ data: "2026-12-01" }), "2026-11"))).toEqual(ids(lista));
  });

  it("não mexe na lista que recebeu", () => {
    const copia = [...lista];
    colocarNaLista(lista, lancamento(), "2026-11");
    expect(lista).toEqual(copia);
  });
});

describe("edição", () => {
  const original = lancamento({ valorCentavos: 5_000, contaId: "pix", pagoPor: "ana" });
  const igual = {
    tipo: original.tipo,
    valorCentavos: original.valorCentavos,
    descricao: original.descricao,
    categoriaId: original.categoriaId,
    data: original.data,
    contaId: original.contaId,
    pagoPor: original.pagoPor,
    status: original.status,
    tags: original.tags,
  };

  it("vai para o banco só o que mudou", () => {
    expect(oQueMudou(original, igual)).toEqual({});
    expect(oQueMudou(original, { ...igual, valorCentavos: 4_590, pagoPor: null })).toEqual({
      valorCentavos: 4_590,
      pagoPor: null,
    });
  });

  it("desfazer volta só os campos que mudaram, com o valor de antes", () => {
    expect(comoEra(original, { valorCentavos: 4_590, contaId: null })).toEqual({ valorCentavos: 5_000, contaId: "pix" });
  });

  it("marcar a conta fixa como paga: desfazer volta o previsto como era", () => {
    const previsto = lancamento({ status: "previsto", data: "2026-11-25", valorCentavos: 20_000, pagoPor: null });
    const { id, ...comoEstava } = previsto;
    expect(id).toBeTruthy();
    const mudancas = oQueMudou(previsto, {
      ...comoEstava,
      valorCentavos: 18_734,
      data: "2026-11-20",
      pagoPor: "ana",
      status: "pago",
    });
    expect(mudancas).toEqual({ valorCentavos: 18_734, data: "2026-11-20", pagoPor: "ana", status: "pago" });
    expect(comoEra(previsto, mudancas)).toEqual({
      valorCentavos: 20_000,
      data: "2026-11-25",
      pagoPor: null,
      status: "previsto",
    });
  });

  it("as tags mudam como uma lista: a mesma lista não muda nada; desfazer volta a de antes", () => {
    const comTags = { ...original, tags: ["viagem-praia"] };
    expect(oQueMudou(comTags, { ...igual, tags: ["viagem-praia"] })).toEqual({});
    const mudancas = oQueMudou(comTags, { ...igual, tags: ["viagem-praia", "ferias"] });
    expect(mudancas).toEqual({ tags: ["viagem-praia", "ferias"] });
    expect(comoEra(comTags, mudancas)).toEqual({ tags: ["viagem-praia"] });
    expect(oQueMudou(comTags, { ...igual, tags: [] })).toEqual({ tags: [] });
  });

  it("virar receita leva a categoria junto; desfazer volta as duas", () => {
    const mudancas = oQueMudou(original, { ...igual, tipo: "receita", categoriaId: "salario" });
    expect(mudancas).toEqual({ tipo: "receita", categoriaId: "salario" });
    expect(comoEra(original, mudancas)).toEqual({ tipo: "despesa", categoriaId: "mercado" });
  });
});
