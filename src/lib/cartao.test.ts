import { describe, expect, it } from "vitest";
import type { Lancamento } from "@/lib/dados/repositorio";
import { somarDias } from "@/lib/lancamento-rapido/datas";
import { mesSeguinte } from "@/lib/meses";
import { sorteador } from "@/lib/sorteio";
import {
  dividirEmParcelas,
  faturaDoMes,
  mesDaFatura,
  periodoDaFatura,
  situacaoDaFatura,
  type Cartao,
} from "./cartao";

const nubank: Cartao = {
  id: "nubank",
  nome: "Nubank",
  tipo: "cartao",
  donoId: null,
  diaFechamento: 3,
  diaVencimento: 10,
};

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
    contaId: "nubank",
    pagoPor: "ana",
    status: "pago",
    parcela: null,
    tags: [],
    ...dados,
  };
}

describe("dividirEmParcelas", () => {
  it("R$ 100 em 3x: a sobra dos centavos vai na primeira", () => {
    expect(dividirEmParcelas(10_000, 3, "2026-11-25").map((p) => p.valorCentavos)).toEqual([3_334, 3_333, 3_333]);
  });

  it("'600 geladeira 10x': dez de R$ 60, uma por mês, no dia da compra", () => {
    const parcelas = dividirEmParcelas(60_000, 10, "2026-11-25");
    expect(parcelas.map((p) => p.valorCentavos)).toEqual(Array(10).fill(6_000));
    expect(parcelas.map((p) => p.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(parcelas.map((p) => p.data)).toEqual([
      "2026-11-25", "2026-12-25", "2027-01-25", "2027-02-25", "2027-03-25",
      "2027-04-25", "2027-05-25", "2027-06-25", "2027-07-25", "2027-08-25",
    ]);
  });

  it("comprou dia 31: num mês mais curto, o último dia — e o mês seguinte volta ao 31", () => {
    expect(dividirEmParcelas(4_000, 4, "2027-12-31").map((p) => p.data)).toEqual([
      "2027-12-31", "2028-01-31", "2028-02-29", "2028-03-31",
    ]);
  });

  it("de qualquer jeito, as parcelas somam o total, e nenhuma passa da primeira", () => {
    const sorteio = sorteador(11);
    for (let i = 0; i < 500; i++) {
      const quantas = sorteio.inteiro(2, 48);
      const total = sorteio.inteiro(quantas, 100_000_000);
      const parcelas = dividirEmParcelas(total, quantas, "2026-11-25");
      expect(parcelas.reduce((soma, p) => soma + p.valorCentavos, 0)).toBe(total);
      const [primeira, ...resto] = parcelas;
      expect(resto.every((p) => p.valorCentavos === resto[0].valorCentavos)).toBe(true);
      expect(primeira.valorCentavos - resto[0].valorCentavos).toBeLessThan(quantas);
    }
  });
});

describe("periodoDaFatura", () => {
  it("fecha 3, vence 10: a de dezembro tem as compras de 3/11 a 2/12", () => {
    expect(periodoDaFatura(nubank, "2026-12")).toEqual({
      inicio: "2026-11-03",
      fim: "2026-12-02",
      fechamento: "2026-12-03",
      vencimento: "2026-12-10",
    });
  });

  it("fecha 25, vence 5: a de dezembro fechou em novembro", () => {
    expect(periodoDaFatura({ diaFechamento: 25, diaVencimento: 5 }, "2026-12")).toEqual({
      inicio: "2026-10-25",
      fim: "2026-11-24",
      fechamento: "2026-11-25",
      vencimento: "2026-12-05",
    });
  });

  it("fecha 31: em fevereiro, fecha no último dia", () => {
    expect(periodoDaFatura({ diaFechamento: 31, diaVencimento: 8 }, "2027-03")).toEqual({
      inicio: "2027-01-31",
      fim: "2027-02-27",
      fechamento: "2027-02-28",
      vencimento: "2027-03-08",
    });
  });

  it("uma fatura começa onde a anterior termina: nenhuma compra fica de fora nem entra em duas", () => {
    const sorteio = sorteador(5);
    for (let i = 0; i < 300; i++) {
      const cartao = { diaFechamento: sorteio.inteiro(1, 31), diaVencimento: sorteio.inteiro(1, 31) };
      let mes = `${sorteio.inteiro(2025, 2030)}-${String(sorteio.inteiro(1, 12)).padStart(2, "0")}`;
      for (let j = 0; j < 14; j++) {
        const este = periodoDaFatura(cartao, mes);
        const proximo = periodoDaFatura(cartao, mesSeguinte(mes));
        expect(somarDias(este.fim, 1), JSON.stringify({ cartao, mes })).toBe(proximo.inicio);
        expect(este.fechamento <= este.vencimento).toBe(true);
        mes = mesSeguinte(mes);
      }
    }
  });
});

describe("mesDaFatura", () => {
  it("compra no dia do fechamento já fica para a fatura seguinte (o 'melhor dia de compra')", () => {
    expect(mesDaFatura(nubank, "2026-12-02")).toBe("2026-12");
    expect(mesDaFatura(nubank, "2026-12-03")).toBe("2027-01");
    expect(mesDaFatura({ diaFechamento: 25, diaVencimento: 5 }, "2026-11-24")).toBe("2026-12");
    expect(mesDaFatura({ diaFechamento: 25, diaVencimento: 5 }, "2026-11-25")).toBe("2027-01");
  });

  it("toda compra cai dentro do período da fatura do mês que ela diz", () => {
    const sorteio = sorteador(9);
    for (let i = 0; i < 2_000; i++) {
      const cartao = { diaFechamento: sorteio.inteiro(1, 31), diaVencimento: sorteio.inteiro(1, 31) };
      const data = somarDias("2026-01-01", sorteio.inteiro(0, 1_500));
      const periodo = periodoDaFatura(cartao, mesDaFatura(cartao, data));
      expect(data >= periodo.inicio && data <= periodo.fim, JSON.stringify({ cartao, data, periodo })).toBe(true);
    }
  });
});

describe("faturaDoMes", () => {
  it("soma as compras do período no cartão; estorno desconta; previsto e outras contas ficam de fora", () => {
    const daFatura = [
      lancamento({ data: "2026-11-03", valorCentavos: 5_000, descricao: "ifood" }),
      lancamento({ data: "2026-12-02", valorCentavos: 21_990, descricao: "farmácia" }),
      lancamento({ data: "2026-11-20", tipo: "receita", valorCentavos: 2_000, descricao: "estorno" }),
    ];
    const foraDela = [
      lancamento({ data: "2026-11-02", valorCentavos: 9_999 }), // fatura de novembro
      lancamento({ data: "2026-12-03", valorCentavos: 9_999 }), // fatura de janeiro
      lancamento({ data: "2026-11-15", valorCentavos: 9_999, contaId: "pix" }),
      lancamento({ data: "2026-11-15", valorCentavos: 9_999, status: "previsto" }),
    ];
    const fatura = faturaDoMes(nubank, "2026-12", [...foraDela, ...daFatura].reverse());
    expect(fatura.totalCentavos).toBe(5_000 + 21_990 - 2_000);
    expect(fatura.lancamentos.map((l) => l.descricao)).toEqual(["ifood", "estorno", "farmácia"]);
    expect(fatura).toMatchObject({ mes: "2026-12", fechamento: "2026-12-03", vencimento: "2026-12-10" });
  });

  it("no mesmo dia, o que foi lançado antes vem antes (os repositórios mandam do mais novo para o mais velho)", () => {
    const primeiro = lancamento({ data: "2026-11-20", descricao: "primeiro" });
    const segundo = lancamento({ data: "2026-11-20", descricao: "segundo" });
    expect(faturaDoMes(nubank, "2026-12", [segundo, primeiro]).lancamentos.map((l) => l.descricao)).toEqual([
      "primeiro",
      "segundo",
    ]);
  });

  it("a parcela entra na fatura do mês dela", () => {
    const parcelas = dividirEmParcelas(60_000, 10, "2026-11-25").map((p) =>
      lancamento({ ...p, parcela: { parcelamentoId: "geladeira", numero: p.numero, total: 10 } }),
    );
    expect(faturaDoMes(nubank, "2026-12", parcelas).lancamentos.map((l) => l.parcela?.numero)).toEqual([1]);
    expect(faturaDoMes(nubank, "2027-01", parcelas).lancamentos.map((l) => l.parcela?.numero)).toEqual([2]);
  });
});

describe("situacaoDaFatura", () => {
  it("aberta até a véspera do fechamento, fechada até o vencimento, depois vencida", () => {
    const dezembro = periodoDaFatura(nubank, "2026-12");
    expect(situacaoDaFatura(dezembro, "2026-12-02")).toBe("aberta");
    expect(situacaoDaFatura(dezembro, "2026-12-03")).toBe("fechada");
    expect(situacaoDaFatura(dezembro, "2026-12-10")).toBe("fechada");
    expect(situacaoDaFatura(dezembro, "2026-12-11")).toBe("vencida");
  });
});
