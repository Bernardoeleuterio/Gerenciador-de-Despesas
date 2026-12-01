import type { Lancamento, Recorrencia } from "@/lib/dados/repositorio";
import { somarDias } from "@/lib/lancamento-rapido/datas";

// As datas das contas fixas: as mesmas contas do banco (privado.vencimento),
// para a demo e para a tela.

function diasNoMes(mes: string): number {
  const [ano, numero] = mes.split("-").map(Number);
  return new Date(Date.UTC(ano, numero, 0)).getUTCDate();
}

/** O vencimento no mês `AAAA-MM`: num mês mais curto que o dia (31 em fevereiro), o último dia. */
export function vencimentoNoMes(mes: string, dia: number): string {
  return `${mes}-${String(Math.min(dia, diasNoMes(mes))).padStart(2, "0")}`;
}

/** Como a conta fixa se lê na lista: "Todo dia 10" — e, de 29 a 31, o aviso do mês curto. */
export function todoDia(recorrencia: Pick<Recorrencia, "dia">): string {
  return recorrencia.dia > 28 ? `Todo dia ${recorrencia.dia} (ou o último do mês)` : `Todo dia ${recorrencia.dia}`;
}

/** Quão perto está o vencimento de um previsto: é o que pede atenção na tela. */
export type Urgencia = "venceu" | "hoje" | "amanha" | null;

/**
 * O que a tela diz de um previsto: "Vence hoje", "Venceu dia 7", "Previsto
 * para o dia 5". Só a conta a pagar tem urgência: receita atrasada não é
 * conta que a família precise pagar.
 */
export function quandoVence(previsto: Pick<Lancamento, "data" | "tipo">, hoje: string): { texto: string; urgencia: Urgencia } {
  const { data, tipo } = previsto;
  const amanha = somarDias(hoje, 1);
  const dia = Number(data.slice(8, 10));
  // De outro mês, o dia sozinho engana: vai com o mês
  const doMes = data.slice(0, 7) === hoje.slice(0, 7);
  const noDia = doMes ? `dia ${dia}` : `${dia}/${Number(data.slice(5, 7))}`;

  if (tipo === "receita") {
    if (data === hoje) return { texto: "Previsto para hoje", urgencia: null };
    if (data === amanha) return { texto: "Previsto para amanhã", urgencia: null };
    return { texto: `${data < hoje ? "Era para" : "Previsto para"} ${doMes ? "o " : ""}${noDia}`, urgencia: null };
  }
  if (data === hoje) return { texto: "Vence hoje", urgencia: "hoje" };
  if (data === amanha) return { texto: "Vence amanhã", urgencia: "amanha" };
  const quando = doMes ? noDia : `em ${noDia}`;
  return data < hoje ? { texto: `Venceu ${quando}`, urgencia: "venceu" } : { texto: `Vence ${quando}`, urgencia: null };
}
