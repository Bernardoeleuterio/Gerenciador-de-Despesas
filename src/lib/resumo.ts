import type { Lancamento } from "@/lib/dados/repositorio";
import { diaDaSemana, somarDias } from "@/lib/lancamento-rapido/datas";
import { diasNoMes, mesDe } from "@/lib/meses";

export interface TotalPorCategoria {
  categoriaId: string;
  totalCentavos: number;
}

export interface TotalPorPessoa {
  /** Nulo quando o lançamento não diz quem pagou. */
  membroId: string | null;
  totalCentavos: number;
}

export interface TotalPorConta {
  /** Nulo quando o lançamento não diz com que conta (ou cartão) foi pago. */
  contaId: string | null;
  totalCentavos: number;
}

export interface Resumo {
  /** Despesas já pagas: o "gasto no mês". */
  despesasCentavos: number;
  /** Receitas já recebidas. */
  receitasCentavos: number;
  /** O realizado: receitas menos despesas, só do que já aconteceu. */
  saldoCentavos: number;
  /** Despesas previstas (contas fixas ainda não pagas): ficam fora do gasto e do saldo. */
  despesasPrevistasCentavos: number;
  /** Receitas previstas (um salário que ainda não caiu): também ficam de fora. */
  receitasPrevistasCentavos: number;
  /** O saldo do fim do mês, se tudo o que está previsto acontecer. */
  saldoPrevistoCentavos: number;
  /** Despesas pagas por categoria, da maior para a menor. */
  porCategoria: TotalPorCategoria[];
  /** Despesas pagas por pessoa, da maior para a menor. */
  porPessoa: TotalPorPessoa[];
  /** Despesas pagas por conta ou cartão, da maior para a menor. */
  porConta: TotalPorConta[];
}

export interface Dia {
  /** `AAAA-MM-DD`. */
  data: string;
  /** Despesas pagas do dia, com a mesma regra do total do mês: os dias somam o mês. */
  despesasCentavos: number;
  /** Todos os lançamentos do dia, na ordem em que vieram. */
  lancamentos: Lancamento[];
}

/** O que entra no "gasto": despesa já paga. Receita e despesa prevista ficam de fora. */
function eGasto(lancamento: Lancamento): boolean {
  return lancamento.tipo === "despesa" && lancamento.status === "pago";
}

/**
 * Os totais saem daqui, calculados na hora a partir dos lançamentos: nada de
 * total guardado, que é o que dessincronizou no Dashboard Financeiro antigo.
 * A mesma função serve à família e à demo.
 */
export function resumir(lancamentos: readonly Lancamento[]): Resumo {
  let despesasCentavos = 0;
  let receitasCentavos = 0;
  let despesasPrevistasCentavos = 0;
  let receitasPrevistasCentavos = 0;
  const porCategoria = new Map<string, number>();
  const porPessoa = new Map<string | null, number>();
  const porConta = new Map<string | null, number>();

  for (const lancamento of lancamentos) {
    const valor = lancamento.valorCentavos;

    if (lancamento.status === "previsto") {
      if (lancamento.tipo === "despesa") despesasPrevistasCentavos += valor;
      else receitasPrevistasCentavos += valor;
      continue;
    }

    if (lancamento.tipo === "receita") {
      receitasCentavos += valor;
      continue;
    }

    despesasCentavos += valor;
    porCategoria.set(lancamento.categoriaId, (porCategoria.get(lancamento.categoriaId) ?? 0) + valor);
    porPessoa.set(lancamento.pagoPor, (porPessoa.get(lancamento.pagoPor) ?? 0) + valor);
    porConta.set(lancamento.contaId, (porConta.get(lancamento.contaId) ?? 0) + valor);
  }

  const saldoCentavos = receitasCentavos - despesasCentavos;
  return {
    despesasCentavos,
    receitasCentavos,
    saldoCentavos,
    despesasPrevistasCentavos,
    receitasPrevistasCentavos,
    saldoPrevistoCentavos: saldoCentavos + receitasPrevistasCentavos - despesasPrevistasCentavos,
    porCategoria: [...porCategoria]
      .map(([categoriaId, totalCentavos]) => ({ categoriaId, totalCentavos }))
      .sort((a, b) => b.totalCentavos - a.totalCentavos || a.categoriaId.localeCompare(b.categoriaId)),
    porPessoa: [...porPessoa]
      .map(([membroId, totalCentavos]) => ({ membroId, totalCentavos }))
      .sort((a, b) => b.totalCentavos - a.totalCentavos || String(a.membroId).localeCompare(String(b.membroId))),
    porConta: [...porConta]
      .map(([contaId, totalCentavos]) => ({ contaId, totalCentavos }))
      .sort((a, b) => b.totalCentavos - a.totalCentavos || String(a.contaId).localeCompare(String(b.contaId))),
  };
}

/**
 * A lista do mês, dia a dia: do dia mais recente para o mais antigo, e dentro
 * do dia na ordem em que os lançamentos vieram. Cada dia traz o seu gasto.
 */
export function agruparPorDia(lancamentos: readonly Lancamento[]): Dia[] {
  const dias = new Map<string, Dia>();
  for (const lancamento of lancamentos) {
    let dia = dias.get(lancamento.data);
    if (!dia) {
      dia = { data: lancamento.data, despesasCentavos: 0, lancamentos: [] };
      dias.set(lancamento.data, dia);
    }
    dia.lancamentos.push(lancamento);
    if (eGasto(lancamento)) dia.despesasCentavos += lancamento.valorCentavos;
  }
  return [...dias.values()].sort((a, b) => b.data.localeCompare(a.data));
}

export interface GastoDoMes {
  /** `AAAA-MM`. */
  mes: string;
  despesasCentavos: number;
}

/**
 * O gasto de cada mês pedido, na ordem pedida: o resumir() de cada um — o
 * mesmo número que a tela do mês mostra no "Gasto no mês".
 */
export function gastoPorMes(lancamentos: readonly Lancamento[], meses: readonly string[]): GastoDoMes[] {
  const doMes = new Map<string, Lancamento[]>();
  for (const lancamento of lancamentos) {
    const mes = mesDe(lancamento.data);
    const lista = doMes.get(mes);
    if (lista) lista.push(lancamento);
    else doMes.set(mes, [lancamento]);
  }
  return meses.map((mes) => ({ mes, despesasCentavos: resumir(doMes.get(mes) ?? []).despesasCentavos }));
}

/** O gasto (despesa paga) entre dois dias, os dois inclusive. */
export function gastoEntre(lancamentos: readonly Lancamento[], de: string, ate: string): number {
  let gasto = 0;
  for (const lancamento of lancamentos) {
    if (eGasto(lancamento) && lancamento.data >= de && lancamento.data <= ate) gasto += lancamento.valorCentavos;
  }
  return gasto;
}

export interface Comparacao {
  /** O último dia comparado: o fim da semana, ou hoje, na semana de hoje. */
  ate: string;
  /** O gasto da semana, do começo dela até `ate`. */
  estaCentavos: number;
  /** O gasto dos mesmos dias, uma semana antes. */
  anteriorCentavos: number;
}

export interface Semana {
  /** O primeiro e o último dia da semana dentro do mês, `AAAA-MM-DD`. */
  inicio: string;
  fim: string;
  /** O gasto da semana inteira (dentro do mês): as semanas somam o gasto do mês. */
  despesasCentavos: number;
  /** Contra os mesmos dias da semana anterior; nula na semana que ainda não começou. */
  comparacao: Comparacao | null;
  /** Os dias com gasto, do mais recente para o mais antigo, com os lançamentos de cada um. */
  dias: Dia[];
}

/**
 * As semanas do mês, de segunda a domingo — assim o fim de semana fica junto
 * —, cortadas no começo e no fim do mês: somadas, dão o gasto do mês. Cada
 * semana se compara com os mesmos dias uma semana antes, então a semana
 * cortada (a do dia 1º, a do fim do mês) não perde para uma semana inteira; a
 * de hoje compara só os dias até hoje. Para comparar a primeira semana, os
 * lançamentos precisam trazer os sete dias antes do mês.
 */
export function agruparPorSemana(lancamentos: readonly Lancamento[], mes: string, hoje: string): Semana[] {
  const ultimoDia = `${mes}-${String(diasNoMes(mes)).padStart(2, "0")}`;
  const semanas: Semana[] = [];
  let inicio = `${mes}-01`;
  while (inicio <= ultimoDia) {
    // Até o domingo (ou o fim do mês)
    const ateODomingo = (7 - diaDaSemana(inicio)) % 7;
    const domingo = somarDias(inicio, ateODomingo);
    const fim = domingo < ultimoDia ? domingo : ultimoDia;

    const daSemana = lancamentos.filter(
      (lancamento) => eGasto(lancamento) && lancamento.data >= inicio && lancamento.data <= fim,
    );
    const ate = fim < hoje ? fim : hoje;
    semanas.push({
      inicio,
      fim,
      despesasCentavos: gastoEntre(daSemana, inicio, fim),
      comparacao:
        inicio > hoje
          ? null
          : {
              ate,
              estaCentavos: gastoEntre(daSemana, inicio, ate),
              anteriorCentavos: gastoEntre(lancamentos, somarDias(inicio, -7), somarDias(ate, -7)),
            },
      dias: agruparPorDia(daSemana),
    });
    inicio = somarDias(fim, 1);
  }
  return semanas;
}
