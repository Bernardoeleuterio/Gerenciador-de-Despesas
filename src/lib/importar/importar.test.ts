import { describe, expect, it } from "vitest";
import { CATEGORIAS_PADRAO } from "@/lib/dados/categorias-padrao";
import type { Armazenamento } from "@/lib/dados/demo";
import type { Lancamento } from "@/lib/dados/repositorio";
import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";
import {
  extrairTransacoesCsv,
  lerDataDoArquivo,
  lerValorComSinalCentavos,
  parsearCsv,
  sugerirMapeamentoCsv,
} from "./csv";
import { faturaDeExemploCsv } from "./exemplo-fatura";
import {
  descricoesParecidas,
  diferencaEmDias,
  janelaDeDuplicados,
  montarPreviaDeImportacao,
  novosLancamentosDaImportacao,
  resumirSelecaoDeImportacao,
} from "./importar";
import { listarMapeamentosSalvos, removerMapeamentoDoBanco, salvarMapeamentoDoBanco } from "./mapeamentos";
import { ehArquivoOfx, lerDataOfx, parsearOfx } from "./ofx";

const catalogo: Catalogo = {
  categorias: CATEGORIAS_PADRAO.map(({ nome, tipo }, indice) => ({ id: `cat-${indice}`, nome, tipo })),
  contas: [
    { id: "conta-pix", nome: "Pix / débito", tipo: "conta" },
    { id: "conta-cartao", nome: "Cartão de crédito", tipo: "cartao" },
  ],
  regras: [],
};

const idDaCategoria = (nome: string) => catalogo.categorias.find((c) => c.nome === nome)!.id;

function lancamento(parcial: Partial<Lancamento> & Pick<Lancamento, "data" | "descricao" | "valorCentavos">): Lancamento {
  return {
    id: crypto.randomUUID(),
    tipo: "despesa",
    categoriaId: idDaCategoria("Outros"),
    contaId: null,
    pagoPor: null,
    status: "pago",
    parcela: null,
    tags: [],
    ...parcial,
  };
}

function armazenamentoEmMemoria(): Armazenamento {
  const dados = new Map<string, string>();
  return {
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => {
      dados.set(chave, valor);
    },
  };
}

describe("CSV: datas, valores, separador e extração", () => {
  it("lê datas BR e ISO válidas e recusa datas impossíveis", () => {
    expect(lerDataDoArquivo("2026-12-01")).toBe("2026-12-01");
    expect(lerDataDoArquivo("2026-12-01T15:30:00")).toBe("2026-12-01");
    expect(lerDataDoArquivo("01/12/2026")).toBe("2026-12-01");
    expect(lerDataDoArquivo("1/12/26")).toBe("2026-12-01");
    expect(lerDataDoArquivo("30/02/2026")).toBeNull();
    expect(lerDataDoArquivo("29/02/2028")).toBe("2028-02-29");
    expect(lerDataDoArquivo("texto")).toBeNull();
  });

  it("lê valores com sinal em BR, US, contábil e D/C; recusa zero e inválidos", () => {
    expect(lerValorComSinalCentavos("-1.250,90")).toBe(-125_090);
    expect(lerValorComSinalCentavos("R$ 89,90")).toBe(8_990);
    expect(lerValorComSinalCentavos("-89.90")).toBe(-8_990);
    expect(lerValorComSinalCentavos("1,250.90")).toBe(125_090);
    expect(lerValorComSinalCentavos("(45,50)")).toBe(-4_550);
    expect(lerValorComSinalCentavos("50,00 D")).toBe(-5_000);
    expect(lerValorComSinalCentavos("3.500,00 C")).toBe(350_000);
    expect(lerValorComSinalCentavos("0,00")).toBeNull();
    expect(lerValorComSinalCentavos("abc")).toBeNull();
  });

  it("lê fatura estilo Nubank (vírgula, positivo = gasto) e extrato BR (ponto e vírgula, negativo = gasto)", () => {
    const nubank = "\uFEFFdate,title,amount\n2026-12-01,\"IFOOD *IFOOD, BR\",50.00\n2026-12-02,Estorno,-12.50\n";
    const tabelaNubank = parsearCsv(nubank);
    expect(tabelaNubank.separador).toBe(",");
    const mapNubank = sugerirMapeamentoCsv(tabelaNubank.cabecalhos);
    expect(mapNubank).toEqual({ data: 0, descricao: 1, valor: 2, sinal: "fatura" });
    const resNubank = extrairTransacoesCsv(tabelaNubank, mapNubank);
    expect(resNubank.ignoradas).toBe(0);
    expect(resNubank.transacoes).toEqual([
      { linha: 2, data: "2026-12-01", descricao: "IFOOD *IFOOD, BR", valorCentavos: 5_000, tipo: "despesa" },
      { linha: 3, data: "2026-12-02", descricao: "Estorno", valorCentavos: 1_250, tipo: "receita" },
    ]);

    const extrato = "Data;Histórico;Valor\r\n01/12/2026;PIX ENVIADO LUZ;-89,90\r\n05/12/2026;SALARIO;3.500,00\r\n;;0,00\r\n";
    const tabelaExtrato = parsearCsv(extrato);
    expect(tabelaExtrato.separador).toBe(";");
    const mapExtrato = sugerirMapeamentoCsv(tabelaExtrato.cabecalhos);
    expect(mapExtrato).toEqual({ data: 0, descricao: 1, valor: 2, sinal: "extrato" });
    const resExtrato = extrairTransacoesCsv(tabelaExtrato, mapExtrato);
    expect(resExtrato.ignoradas).toBe(1);
    expect(resExtrato.transacoes).toEqual([
      { linha: 2, data: "2026-12-01", descricao: "PIX ENVIADO LUZ", valorCentavos: 8_990, tipo: "despesa" },
      { linha: 3, data: "2026-12-05", descricao: "SALARIO", valorCentavos: 350_000, tipo: "receita" },
    ]);
  });
});

describe("OFX: 1.x (SGML) e 2.x (XML)", () => {
  it("detecta OFX, lê datas com fuso e extrai transações em SGML e XML", () => {
    expect(ehArquivoOfx("<OFX>...", "extrato.txt")).toBe(true);
    expect(ehArquivoOfx("qualquer", "fatura.OFX")).toBe(true);
    expect(ehArquivoOfx("date,title,amount", "fatura.csv")).toBe(false);
    expect(lerDataOfx("20261201120000[-3:BRT]")).toBe("2026-12-01");
    expect(lerDataOfx("20260230")).toBeNull();

    const ofxSgml = [
      "OFXHEADER:100",
      "<OFX>",
      "<SIGNONMSGSRSV1><SONRS><FI><ORG>Banco Inter</FI></SONRS></SIGNONMSGSRSV1>",
      "<BANKTRANLIST>",
      "<STMTTRN>",
      "<TRNTYPE>DEBIT",
      "<DTPOSTED>20261201120000[-3:BRT]",
      "<TRNAMT>-45.50",
      "<MEMO>DROGASIL &amp; CIA",
      "<STMTTRN>",
      "<TRNTYPE>CREDIT",
      "<DTPOSTED>20261205",
      "<TRNAMT>3500.00",
      "<NAME>SALARIO EMPRESA",
      "</BANKTRANLIST>",
      "</OFX>",
    ].join("\n");

    const res = parsearOfx(ofxSgml);
    expect(res.nomeBanco).toBe("Banco Inter");
    expect(res.ignoradas).toBe(0);
    expect(res.transacoes).toEqual([
      { linha: 1, data: "2026-12-01", descricao: "DROGASIL & CIA", valorCentavos: 4_550, tipo: "despesa" },
      { linha: 2, data: "2026-12-05", descricao: "SALARIO EMPRESA", valorCentavos: 350_000, tipo: "receita" },
    ]);
  });
});

describe("prévia, regras de categoria e detecção de duplicados", () => {
  it("identifica descrições parecidas e diferenças em dias", () => {
    expect(diferencaEmDias("2026-12-01", "2026-12-03")).toBe(2);
    expect(diferencaEmDias("2026-11-30", "2026-12-02")).toBe(2);
    expect(descricoesParecidas("IFOOD *IFOOD BR", "ifood")).toBe(true);
    expect(descricoesParecidas("DROGASIL 142", "Farmácia Drogasil")).toBe(true);
    expect(descricoesParecidas("UBER *TRIP", "Padaria do Zé")).toBe(false);
  });

  it("marca duplicado só com mesmo valor, até 2 dias e descrição parecida — 1 para 1, desmarcado por padrão", () => {
    const existentes: Lancamento[] = [
      lancamento({ id: "l-ifood", data: "2026-12-01", descricao: "ifood", valorCentavos: 5_000 }),
      lancamento({ id: "l-cafe", data: "2026-12-02", descricao: "padaria", valorCentavos: 1_200 }),
    ];

    const transacoes = [
      // Mesmo valor, 2 dias depois, descrição parecida → duplicado!
      { linha: 2, data: "2026-12-03", descricao: "IFOOD *IFOOD BR", valorCentavos: 5_000, tipo: "despesa" as const },
      // Mesmo valor, 3 dias depois → fora da janela de 2 dias, NÃO é duplicado
      { linha: 3, data: "2026-12-04", descricao: "IFOOD *IFOOD BR", valorCentavos: 5_000, tipo: "despesa" as const },
      // Dois cafés iguais no extrato, só 1 no app → só o primeiro marca duplicado (1-para-1)
      { linha: 4, data: "2026-12-02", descricao: "PADARIA CENTRAL", valorCentavos: 1_200, tipo: "despesa" as const },
      { linha: 5, data: "2026-12-02", descricao: "PADARIA CENTRAL", valorCentavos: 1_200, tipo: "despesa" as const },
      // Mesmo valor e mesmo dia, mas descrição completamente diferente → NÃO é duplicado
      { linha: 6, data: "2026-12-01", descricao: "UBER *TRIP", valorCentavos: 5_000, tipo: "despesa" as const },
    ];

    expect(janelaDeDuplicados(transacoes)).toEqual({ inicio: "2026-11-29", fim: "2026-12-06" });

    const catalogoComRegra: Catalogo = {
      ...catalogo,
      regras: [{ termo: "padaria central", categoriaId: idDaCategoria("Lazer") }],
    };
    const previa = montarPreviaDeImportacao(transacoes, existentes, catalogoComRegra);

    expect(previa[0].duplicadoDe?.id).toBe("l-ifood");
    expect(previa[0].selecionado).toBe(false);
    expect(previa[0].categoriaId).toBe(idDaCategoria("Delivery e restaurantes"));

    expect(previa[1].duplicadoDe).toBeNull();
    expect(previa[1].selecionado).toBe(true);

    expect(previa[2].duplicadoDe?.id).toBe("l-cafe");
    expect(previa[2].selecionado).toBe(false);
    // Regra aprendida da família aplicada antes das palavras-chave
    expect(previa[2].categoriaId).toBe(idDaCategoria("Lazer"));

    expect(previa[3].duplicadoDe).toBeNull();
    expect(previa[3].selecionado).toBe(true);

    expect(previa[4].duplicadoDe).toBeNull();
    expect(previa[4].selecionado).toBe(true);
    expect(previa[4].categoriaId).toBe(idDaCategoria("Transporte"));

    // Total da seleção sai do resumo.ts (itens 1, 3 e 4: 5000 + 1200 + 5000 = 11200)
    const resumo = resumirSelecaoDeImportacao(previa);
    expect(resumo.despesasCentavos).toBe(11_200);
  });

  it("novosLancamentosDaImportacao zera a conta em receita quando a conta escolhida é cartão", () => {
    const previa = montarPreviaDeImportacao(
      [
        { linha: 2, data: "2026-12-01", descricao: "Uber", valorCentavos: 2_500, tipo: "despesa" },
        { linha: 3, data: "2026-12-01", descricao: "Estorno", valorCentavos: 1_000, tipo: "receita" },
      ],
      [],
      catalogo,
    );
    const novos = novosLancamentosDaImportacao(previa, {
      contaId: "conta-cartao",
      contaEhCartao: true,
      pagoPor: "membro-1",
    });
    expect(novos).toHaveLength(2);
    expect(novos[0].contaId).toBe("conta-cartao");
    expect(novos[1].contaId).toBeNull();
  });

  it("faturaDeExemploCsv gera um duplicado real contra os existentes e 3 compras novas", () => {
    const existente = lancamento({ data: "2026-12-10", descricao: "ifood", valorCentavos: 5_000 });
    const csv = faturaDeExemploCsv("2026-12-11", [existente]);
    const tabela = parsearCsv(csv);
    const { transacoes } = extrairTransacoesCsv(tabela, sugerirMapeamentoCsv(tabela.cabecalhos));
    const previa = montarPreviaDeImportacao(transacoes, [existente], catalogo);
    expect(previa).toHaveLength(4);
    expect(previa.filter((i) => i.duplicadoDe !== null)).toHaveLength(1);
    expect(previa.filter((i) => i.selecionado)).toHaveLength(3);
  });
});

describe("mapeamentos de colunas salvos por banco", () => {
  it("salva, atualiza sem duplicar, lista ordenado e remove", () => {
    const storage = armazenamentoEmMemoria();
    expect(listarMapeamentosSalvos(storage)).toEqual([]);

    salvarMapeamentoDoBanco(storage, "Nubank fatura", { data: 0, descricao: 1, valor: 2, sinal: "fatura" });
    salvarMapeamentoDoBanco(storage, "Inter extrato", { data: 0, descricao: 2, valor: 3, sinal: "extrato" });
    // Atualizar com caixa diferente substitui em vez de duplicar
    const lista = salvarMapeamentoDoBanco(storage, "nubank fatura", {
      data: 1,
      descricao: 2,
      valor: 0,
      sinal: "fatura",
    });
    expect(lista).toEqual([
      { banco: "Inter extrato", mapeamento: { data: 0, descricao: 2, valor: 3, sinal: "extrato" } },
      { banco: "nubank fatura", mapeamento: { data: 1, descricao: 2, valor: 0, sinal: "fatura" } },
    ]);

    const aposRemover = removerMapeamentoDoBanco(storage, "Inter extrato");
    expect(aposRemover).toHaveLength(1);
    expect(aposRemover[0].banco).toBe("nubank fatura");
  });
});
