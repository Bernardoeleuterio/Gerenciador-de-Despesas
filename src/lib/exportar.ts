import type { Categoria, Conta, Lancamento, Membro } from "@/lib/dados/repositorio";
import { escreverTags } from "@/lib/tags";

// Os lançamentos em CSV, para abrir no Excel ou no Google Planilhas: um
// arquivo montado no próprio navegador, nos dois modos, sem servidor.

/** "Tudo": um período que cabe qualquer lançamento da família. */
export const TODO_O_PERIODO = { de: "1900-01-01", ate: "2999-12-31" } as const;

/** O que o CSV precisa para trocar os ids pelos nomes. */
export interface CatalogoDoCsv {
  categorias: readonly Categoria[];
  contas: readonly Conta[];
  membros: readonly Membro[];
}

export const COLUNAS_DO_CSV = [
  "Data",
  "Tipo",
  "Situação",
  "Descrição",
  "Categoria",
  "Valor",
  "Conta",
  "Quem pagou",
  "Parcela",
  "Tags",
] as const;

/** O BOM do UTF-8: sem ele, o Excel abre o arquivo com os acentos trocados. */
const BOM = "\uFEFF";

/**
 * Um campo de texto do CSV. O que começa como fórmula (`=`, `+`, `-`, `@`)
 * ganha um apóstrofo na frente: aberto no Excel, um "=HIPERLINK(...)" numa
 * descrição viraria fórmula (CSV injection). Ponto e vírgula, aspas e quebra
 * de linha vão entre aspas, com as aspas dobradas.
 */
function campo(texto: string): string {
  const seguro = /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
  return /[";\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

/** 123456 → "1234,56": vírgula nos centavos, sem ponto de milhar — o Excel em português lê como número. */
function valor(centavos: number): string {
  return `${Math.trunc(centavos / 100)},${String(centavos % 100).padStart(2, "0")}`;
}

function situacao(lancamento: Lancamento): string {
  if (lancamento.tipo === "receita") return lancamento.status === "pago" ? "Recebida" : "A receber";
  return lancamento.status === "pago" ? "Pago" : "A pagar";
}

/**
 * Os lançamentos em CSV, do jeito que o Excel em português abre direto: ponto
 * e vírgula entre as colunas, vírgula nos centavos, a data em `AAAA-MM-DD` (que
 * nenhuma planilha confunde) e o BOM na frente. Do dia mais antigo para o mais
 * novo; no mesmo dia, na ordem em que foram lançados (o repositório manda o
 * mais recente primeiro). A parcela sai como "3 de 10": "3/10" viraria data;
 * as tags, como na tela: "#viagem-praia #ferias".
 */
export function lancamentosEmCsv(lancamentos: readonly Lancamento[], catalogo: CatalogoDoCsv): string {
  const categoria = new Map(catalogo.categorias.map((item) => [item.id, item.nome]));
  const conta = new Map(catalogo.contas.map((item) => [item.id, item.nome]));
  const membro = new Map(catalogo.membros.map((item) => [item.id, item.apelido]));

  const ordenados = [...lancamentos].reverse().sort((a, b) => a.data.localeCompare(b.data));
  const linhas = ordenados.map((lancamento) =>
    [
      lancamento.data,
      lancamento.tipo === "despesa" ? "Gasto" : "Receita",
      situacao(lancamento),
      campo(lancamento.descricao),
      campo(categoria.get(lancamento.categoriaId) ?? "Sem categoria"),
      valor(lancamento.valorCentavos),
      campo(lancamento.contaId === null ? "" : (conta.get(lancamento.contaId) ?? "")),
      campo(lancamento.pagoPor === null ? "" : (membro.get(lancamento.pagoPor) ?? "")),
      lancamento.parcela ? `${lancamento.parcela.numero} de ${lancamento.parcela.total}` : "",
      escreverTags(lancamento.tags),
    ].join(";"),
  );
  return BOM + [COLUNAS_DO_CSV.join(";"), ...linhas].join("\r\n") + "\r\n";
}

/**
 * O nome do arquivo: "despesas-2026-11.csv"; tudo, ou o resultado de uma
 * busca, com o dia em que saiu ("despesas-tudo-2026-12-02.csv",
 * "despesas-busca-2026-12-02.csv").
 */
export function nomeDoCsv(periodo: { mes: string } | { tudoAte: string } | { buscaEm: string }): string {
  if ("mes" in periodo) return `despesas-${periodo.mes}.csv`;
  return "tudoAte" in periodo ? `despesas-tudo-${periodo.tudoAte}.csv` : `despesas-busca-${periodo.buscaEm}.csv`;
}
