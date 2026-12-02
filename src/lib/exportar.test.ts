import { describe, expect, it } from "vitest";
import { familiaDeExemplo } from "@/lib/dados/exemplo";
import type { Lancamento } from "@/lib/dados/repositorio";
import { mesDe } from "@/lib/meses";
import { COLUNAS_DO_CSV, lancamentosEmCsv, nomeDoCsv } from "./exportar";
import { resumir } from "./resumo";

const catalogo = {
  categorias: [
    { id: "mercado", nome: "Mercado", icone: "🛒", tipo: "despesa" as const },
    { id: "salario", nome: "Salário", icone: "💼", tipo: "receita" as const },
  ],
  contas: [{ id: "cartao", nome: "Cartão; da Ana", tipo: "cartao" as const, donoId: null, diaFechamento: 3, diaVencimento: 10 }],
  membros: [{ id: "ana", apelido: "Ana", papel: "membro" as const }],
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
    contaId: null,
    pagoPor: null,
    status: "pago",
    parcela: null,
    tags: [],
    ...dados,
  };
}

/** As linhas do CSV, sem o BOM e sem a linha vazia do fim. */
function linhas(csv: string): string[] {
  return csv.slice(1).split("\r\n").slice(0, -1);
}

describe("lancamentosEmCsv", () => {
  it("começa com o BOM e o cabeçalho, separa por ponto e vírgula e termina as linhas com CRLF", () => {
    const csv = lancamentosEmCsv([], catalogo);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toBe(`\uFEFF${COLUNAS_DO_CSV.join(";")}\r\n`);
    expect(COLUNAS_DO_CSV.join(";")).toBe("Data;Tipo;Situação;Descrição;Categoria;Valor;Conta;Quem pagou;Parcela;Tags");
  });

  it("uma linha por lançamento, com os nomes no lugar dos ids e o valor com vírgula", () => {
    const csv = lancamentosEmCsv(
      [
        lancamento({ data: "2026-11-05", tipo: "receita", categoriaId: "salario", valorCentavos: 420000, pagoPor: "ana", descricao: "salário" }),
        lancamento({ data: "2026-11-10", valorCentavos: 123456, contaId: "cartao", descricao: "mercado do mês" }),
        lancamento({ data: "2026-11-20", valorCentavos: 5, status: "previsto", descricao: "luz" }),
        lancamento({ data: "2026-11-21", valorCentavos: 6000, parcela: { parcelamentoId: "p", numero: 3, total: 10 }, descricao: "geladeira", tags: ["casa-nova", "cozinha"] }),
      ],
      catalogo,
    );
    expect(linhas(csv).slice(1)).toEqual([
      "2026-11-05;Receita;Recebida;salário;Salário;4200,00;;Ana;;",
      '2026-11-10;Gasto;Pago;mercado do mês;Mercado;1234,56;"Cartão; da Ana";;;',
      "2026-11-20;Gasto;A pagar;luz;Mercado;0,05;;;;",
      "2026-11-21;Gasto;Pago;geladeira;Mercado;60,00;;;3 de 10;#casa-nova #cozinha",
    ]);
  });

  it("do dia mais antigo para o mais novo; no mesmo dia, na ordem em que foram lançados", () => {
    // O repositório manda do mais recente para o mais antigo
    const doRepositorio = [
      lancamento({ data: "2026-11-12", descricao: "terceiro" }),
      lancamento({ data: "2026-11-10", descricao: "segundo" }),
      lancamento({ data: "2026-11-10", descricao: "primeiro" }),
    ];
    const descricoes = linhas(lancamentosEmCsv(doRepositorio, catalogo))
      .slice(1)
      .map((linha) => linha.split(";")[3]);
    expect(descricoes).toEqual(["primeiro", "segundo", "terceiro"]);
  });

  it("aspas, ponto e vírgula e quebra de linha vão entre aspas", () => {
    const csv = lancamentosEmCsv([lancamento({ descricao: 'pão "francês"; e leite\nda padaria' })], catalogo);
    expect(csv).toContain(';"pão ""francês""; e leite\nda padaria";');
  });

  it("texto que começa como fórmula ganha um apóstrofo: no Excel, não vira fórmula", () => {
    for (const perigoso of ['=HIPERLINK("http://exemplo.com";"clique")', "+55 recarga", "-10 desconto", "@soma"]) {
      const descricao = linhas(lancamentosEmCsv([lancamento({ descricao: perigoso })], catalogo))[1];
      expect(descricao).toContain(`'${perigoso.replace(/"/g, '""')}`);
    }
    // No meio do texto não tem perigo
    expect(lancamentosEmCsv([lancamento({ descricao: "uber 2=1" })], catalogo)).toContain(";uber 2=1;");
  });

  it("na família de exemplo: uma linha por lançamento do mês, e os gastos pagos somam o gasto do mês", () => {
    const exemplo = familiaDeExemplo("2026-11-28");
    const doMes = exemplo.lancamentos.filter((item) => mesDe(item.data) === "2026-11");
    const corpo = linhas(lancamentosEmCsv(doMes, exemplo)).slice(1);
    expect(corpo).toHaveLength(doMes.length);
    const centavos = (texto: string) => Number(texto.replace(",", ""));
    const gasto = corpo
      .map((linha) => linha.split(";"))
      .filter((colunas) => colunas[1] === "Gasto" && colunas[2] === "Pago")
      .reduce((soma, colunas) => soma + centavos(colunas[5]), 0);
    expect(gasto).toBe(resumir(doMes).despesasCentavos);
  });
});

describe("nomeDoCsv", () => {
  it("o mês, ou tudo até o dia em que saiu", () => {
    expect(nomeDoCsv({ mes: "2026-11" })).toBe("despesas-2026-11.csv");
    expect(nomeDoCsv({ tudoAte: "2026-12-02" })).toBe("despesas-tudo-2026-12-02.csv");
    expect(nomeDoCsv({ buscaEm: "2026-12-02" })).toBe("despesas-busca-2026-12-02.csv");
  });
});
