import type { Lancamento } from "@/lib/dados/repositorio";
import { formatarReais } from "@/lib/formato";
import { diasNoMes, mesAnterior, mesDe, mesSeguinte } from "@/lib/meses";

// O que a tela dos relatórios precisa além das contas (que vêm do resumo.ts):
// que meses mostrar, o que buscar e a escala do gráfico.

/** A evolução mostra de 6 a 12 meses. */
export const MESES_DA_EVOLUCAO = { minimo: 6, maximo: 12 } as const;

function voltar(mes: string, quantos: number): string {
  let resultado = mes;
  for (let i = 0; i < quantos; i++) resultado = mesAnterior(resultado);
  return resultado;
}

export interface PeriodoDoRelatorio {
  /** O último mês da evolução, `AAAA-MM`. */
  fimDaEvolucao: string;
  /** O primeiro e o último dia a buscar, `AAAA-MM-DD`. */
  buscarDe: string;
  buscarAte: string;
}

/**
 * O que o relatório de um mês precisa: a evolução termina no mês de hoje —
 * assim ela não pula quando se escolhe outro mês nela —, a não ser que o mês
 * escolhido seja de antes dela (ou do futuro): aí termina nele. Busca os doze
 * meses da evolução e o mês antes do escolhido, que é o da comparação (e onde
 * está a semana antes do dia 1º).
 */
export function periodoDoRelatorio(mes: string, mesDeHoje: string): PeriodoDoRelatorio {
  const antesDaEvolucao = mes < voltar(mesDeHoje, MESES_DA_EVOLUCAO.maximo - 1);
  const fimDaEvolucao = antesDaEvolucao || mes > mesDeHoje ? mes : mesDeHoje;
  const comeco = voltar(fimDaEvolucao, MESES_DA_EVOLUCAO.maximo - 1);
  const anterior = mesAnterior(mes);
  return {
    fimDaEvolucao,
    buscarDe: `${anterior < comeco ? anterior : comeco}-01`,
    buscarAte: `${fimDaEvolucao}-${String(diasNoMes(fimDaEvolucao)).padStart(2, "0")}`,
  };
}

/**
 * Os meses da evolução, até `fim`: do primeiro com algum lançamento (dentro
 * dos doze), para a família que começou há pouco não ver um ano de colunas
 * vazias — mas pelo menos seis.
 */
export function mesesDaEvolucao(lancamentos: readonly Lancamento[], fim: string): string[] {
  const maisAntigo = voltar(fim, MESES_DA_EVOLUCAO.maximo - 1);
  let primeiro = voltar(fim, MESES_DA_EVOLUCAO.minimo - 1);
  for (const lancamento of lancamentos) {
    const mes = mesDe(lancamento.data);
    if (mes >= maisAntigo && mes < primeiro) primeiro = mes;
  }
  const meses: string[] = [];
  for (let mes = primeiro; mes <= fim; mes = mesSeguinte(mes)) meses.push(mes);
  return meses;
}

export interface Escala {
  /** O topo do eixo, um valor redondo, em centavos. */
  tetoCentavos: number;
  /** As marcas do eixo, de 0 até o teto, em centavos. */
  marcas: number[];
}

/** Os passos "redondos" do eixo, em reais: 1, 2, 2,5 e 5 vezes uma potência de 10. */
const PASSOS = [1, 2, 2.5, 5];

/**
 * A escala do eixo para valores até `maiorCentavos`: umas quatro marcas
 * redondas (0, 2.500, 5.000, 7.500, 10.000), com o teto logo acima do maior.
 */
export function escalaDoEixo(maiorCentavos: number): Escala {
  const maior = Math.max(maiorCentavos / 100, 1);
  const bruto = maior / 4;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const passo = (PASSOS.find((candidato) => candidato * potencia >= bruto) ?? 10) * potencia;
  const intervalos = Math.ceil(maior / passo - 1e-9);
  const marcas = Array.from({ length: intervalos + 1 }, (_, i) => Math.round(i * passo * 100));
  return { tetoCentavos: marcas.at(-1)!, marcas };
}

const INTEIRO = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const MIL = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/**
 * O rótulo de uma marca do eixo, em reais: por extenso abaixo de 10 mil
 * ("2.500"), compacto acima ("25 mil"). O estilo é um só no eixo: decide o teto.
 */
export function rotuloDaMarca(centavos: number, tetoCentavos: number): string {
  const reais = centavos / 100;
  if (tetoCentavos < 1_000_000) return INTEIRO.format(reais);
  return reais === 0 ? "0" : `${MIL.format(reais / 1000)} mil`;
}

/**
 * Um mês contra o anterior: "R$ 748,27 a mais que em outubro (+11%)." — e,
 * no mês que não acabou (`parcial`), "Até hoje, …". `contra` é o com quê:
 * "em outubro", "até o dia 16 de novembro". Sem nada antes, sem porcentagem.
 */
export function fraseDaVariacao(agora: number, antes: number, contra: string, parcial = false): string {
  const comeco = parcial ? "Até hoje, " : "";
  const diferenca = agora - antes;
  if (diferenca === 0) return `${comeco}${parcial ? "o" : "O"} mesmo que ${contra}.`;
  const porcentagem = antes > 0 ? ` (${diferenca > 0 ? "+" : "−"}${Math.round((Math.abs(diferenca) / antes) * 100)}%)` : "";
  return `${comeco}${formatarReais(Math.abs(diferenca))} a ${diferenca > 0 ? "mais" : "menos"} que ${contra}${porcentagem}.`;
}
