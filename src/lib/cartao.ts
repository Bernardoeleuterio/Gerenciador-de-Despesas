import type { Conta, Lancamento } from "@/lib/dados/repositorio";
import { somarDias } from "@/lib/lancamento-rapido/datas";
import { mesAnterior, mesDe, mesSeguinte } from "@/lib/meses";
import { vencimentoNoMes } from "@/lib/recorrencias";

// O cartão de crédito: as parcelas de uma compra e a fatura de cada mês. As
// contas são as mesmas na família e na demo; a tela só desenha.

/** Um cartão: a conta do tipo cartão, com o dia em que a fatura fecha e o dia em que vence. */
export interface Cartao extends Conta {
  tipo: "cartao";
  diaFechamento: number;
  diaVencimento: number;
}

export function ehCartao(conta: Conta): conta is Cartao {
  return conta.tipo === "cartao" && conta.diaFechamento !== null && conta.diaVencimento !== null;
}

/** De 2 a 48 parcelas: o mesmo limite do banco. */
export const MAXIMO_DE_PARCELAS = 48;

export interface ParcelaDaCompra {
  numero: number;
  valorCentavos: number;
  data: string;
}

/**
 * A compra dividida em parcelas: uma por mês, no dia da compra (num mês mais
 * curto, no último dia dele). Os centavos que não dividem certo vão na
 * primeira: R$ 100 em 3x são 33,34 + 33,33 + 33,33.
 */
export function dividirEmParcelas(totalCentavos: number, quantas: number, data: string): ParcelaDaCompra[] {
  const base = Math.floor(totalCentavos / quantas);
  const sobra = totalCentavos - base * quantas;
  // O dia é sempre o da compra: comprou dia 31, a de fevereiro cai no 28 e a de março volta ao 31
  const dia = Number(data.slice(8, 10));
  const parcelas: ParcelaDaCompra[] = [];
  let mes = mesDe(data);
  for (let numero = 1; numero <= quantas; numero++) {
    parcelas.push({ numero, valorCentavos: base + (numero === 1 ? sobra : 0), data: vencimentoNoMes(mes, dia) });
    mes = mesSeguinte(mes);
  }
  return parcelas;
}

type DiasDoCartao = Pick<Cartao, "diaFechamento" | "diaVencimento">;

export interface PeriodoDaFatura {
  /** A primeira data de compra que entra: o dia do fechamento anterior. */
  inicio: string;
  /** A última: a véspera do fechamento. Compra no dia do fechamento já fica para a fatura seguinte. */
  fim: string;
  fechamento: string;
  vencimento: string;
}

// A fatura fecha no mesmo mês em que vence quando o fechamento vem antes do
// vencimento (fecha 3, vence 10); senão, no mês anterior (fecha 25, vence 5).
function mesDoFechamento(cartao: DiasDoCartao, mesDoVencimento: string): string {
  return cartao.diaFechamento < cartao.diaVencimento ? mesDoVencimento : mesAnterior(mesDoVencimento);
}

/** A fatura que vence no mês `mes` (`AAAA-MM`): de que dia a que dia entram as compras, quando fecha e quando vence. */
export function periodoDaFatura(cartao: DiasDoCartao, mes: string): PeriodoDaFatura {
  const fechaEm = mesDoFechamento(cartao, mes);
  const fechamento = vencimentoNoMes(fechaEm, cartao.diaFechamento);
  return {
    inicio: vencimentoNoMes(mesAnterior(fechaEm), cartao.diaFechamento),
    fim: somarDias(fechamento, -1),
    fechamento,
    vencimento: vencimentoNoMes(mes, cartao.diaVencimento),
  };
}

/** Em que fatura entra uma compra do dia `data`: o mês em que ela vence. */
export function mesDaFatura(cartao: DiasDoCartao, data: string): string {
  const fechamentoNoMes = vencimentoNoMes(mesDe(data), cartao.diaFechamento);
  const fechaEm = data < fechamentoNoMes ? mesDe(data) : mesSeguinte(mesDe(data));
  return cartao.diaFechamento < cartao.diaVencimento ? fechaEm : mesSeguinte(fechaEm);
}

export interface Fatura extends PeriodoDaFatura {
  /** O mês em que vence, `AAAA-MM`. */
  mes: string;
  /** Os gastos menos os estornos (receita no cartão). O previsto ainda não pago fica de fora. */
  totalCentavos: number;
  /** As compras, da mais antiga para a mais recente, como no extrato do banco. */
  lancamentos: Lancamento[];
}

/**
 * A fatura do cartão que vence no mês `mes`, a partir dos lançamentos (os
 * repositórios devolvem do mais recente para o mais antigo). É uma visão à
 * parte: no gasto do mês, a compra conta no mês em que foi feita.
 */
export function faturaDoMes(cartao: Cartao, mes: string, lancamentos: Lancamento[]): Fatura {
  const periodo = periodoDaFatura(cartao, mes);
  const daFatura = lancamentos
    .filter(
      (lancamento) =>
        lancamento.contaId === cartao.id &&
        lancamento.status === "pago" &&
        lancamento.data >= periodo.inicio &&
        lancamento.data <= periodo.fim,
    )
    // Ao contrário, e por data: no mesmo dia, o que foi lançado antes vem antes
    .reverse()
    .sort((a, b) => a.data.localeCompare(b.data));
  const totalCentavos = daFatura.reduce(
    (total, lancamento) => total + (lancamento.tipo === "despesa" ? lancamento.valorCentavos : -lancamento.valorCentavos),
    0,
  );
  return { ...periodo, mes, totalCentavos, lancamentos: daFatura };
}

/** Em que pé está a fatura hoje: ainda recebendo compras, fechada à espera do vencimento ou já vencida. */
export function situacaoDaFatura(periodo: PeriodoDaFatura, hoje: string): "aberta" | "fechada" | "vencida" {
  if (hoje < periodo.fechamento) return "aberta";
  return hoje <= periodo.vencimento ? "fechada" : "vencida";
}
