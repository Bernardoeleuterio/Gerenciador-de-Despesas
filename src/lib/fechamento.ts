import { ordenarRecorrencias, type Lancamento, type Recorrencia } from "@/lib/dados/repositorio";
import { diasNoMes, mesAnterior, mesDe } from "@/lib/meses";
import { resumir, type TotalPorCategoria } from "@/lib/resumo";

// O resumo do dia 1: quando o mês vira, a tela inicial mostra como fechou o
// mês que acabou, sem ninguém pedir. As contas saem do resumo.ts, como as da
// tela do mês e as dos relatórios.

/**
 * Onde o aparelho lembra até que mês o resumo já foi fechado (`AAAA-MM`): uma
 * conveniência de cada celular, no navegador — não é dado da família.
 */
export const CHAVE_RESUMO_FECHADO = "gerenciador-de-despesas:resumo-fechado-ate";

/** Do dia 1 ao 7 do mês novo, o resumo do mês que fechou aparece sozinho na tela inicial. */
export const DIAS_DO_RESUMO = 7;

/** Quantas categorias o resumo mostra: as maiores do mês. */
export const MAIORES_CATEGORIAS = 3;

/** Uma conta fixa de gasto no mês novo, com o vencimento já no calendário dele. */
export interface ContaFixaDoMes {
  /** O id da conta fixa. */
  id: string;
  descricao: string;
  /** O vencimento no mês, `AAAA-MM-DD`: o dia 31 cai no último dia do mês mais curto. */
  data: string;
  /** O valor esperado. */
  valorCentavos: number;
}

export interface Fechamento {
  /** O mês que fechou, `AAAA-MM`. */
  mes: string;
  /** O gasto do mês que fechou: o mesmo "gasto no mês" da tela do mês. */
  despesasCentavos: number;
  /** O gasto do mês antes dele, para a variação; nulo se ele não teve lançamento nenhum. */
  anteriorCentavos: number | null;
  /** As maiores categorias de gasto do mês que fechou, da maior para a menor. */
  maiores: TotalPorCategoria[];
  /** As contas fixas de gasto do mês novo, pelo vencimento. */
  contasFixas: ContaFixaDoMes[];
}

/** Se o resumo do mês que fechou ainda aparece sozinho hoje: só nos primeiros dias do mês. */
export function eTempoDoResumo(hoje: string): boolean {
  return Number(hoje.slice(8, 10)) <= DIAS_DO_RESUMO;
}

/** O que o resumo precisa buscar, `AAAA-MM-DD`: o mês que fechou e o mês antes dele. */
export function periodoDoFechamento(mesNovo: string): { de: string; ate: string } {
  const fechou = mesAnterior(mesNovo);
  return { de: `${mesAnterior(fechou)}-01`, ate: `${fechou}-${String(diasNoMes(fechou)).padStart(2, "0")}` };
}

/**
 * Como fechou o mês antes de `mesNovo`: o gasto, o do mês anterior a ele (para
 * a variação), as maiores categorias e as contas fixas de gasto do mês novo.
 * Nulo quando o mês que fechou não teve gasto: não há o que resumir.
 */
export function fecharOMes(
  lancamentos: readonly Lancamento[],
  recorrencias: readonly Recorrencia[],
  mesNovo: string,
): Fechamento | null {
  const mes = mesAnterior(mesNovo);
  const resumo = resumir(lancamentos.filter((lancamento) => mesDe(lancamento.data) === mes));
  if (resumo.despesasCentavos === 0) return null;

  const doAnterior = lancamentos.filter((lancamento) => mesDe(lancamento.data) === mesAnterior(mes));
  const ultimoDia = diasNoMes(mesNovo);
  return {
    mes,
    despesasCentavos: resumo.despesasCentavos,
    anteriorCentavos: doAnterior.length > 0 ? resumir(doAnterior).despesasCentavos : null,
    maiores: resumo.porCategoria.slice(0, MAIORES_CATEGORIAS),
    contasFixas: ordenarRecorrencias(recorrencias.filter((recorrencia) => recorrencia.tipo === "despesa")).map(
      (recorrencia) => ({
        id: recorrencia.id,
        descricao: recorrencia.descricao,
        data: `${mesNovo}-${String(Math.min(recorrencia.dia, ultimoDia)).padStart(2, "0")}`,
        valorCentavos: recorrencia.valorCentavos,
      }),
    ),
  };
}
