import type { Lancamento } from "@/lib/dados/repositorio";

export interface TotalPorCategoria {
  categoriaId: string;
  totalCentavos: number;
}

export interface TotalPorPessoa {
  /** Nulo quando o lançamento não diz quem pagou. */
  membroId: string | null;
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
