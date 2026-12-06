import type { Lancamento, Recorrencia } from "@/lib/dados/repositorio";
import { diasNoMes, mesDe } from "@/lib/meses";
import { vencimentoNoMes } from "@/lib/recorrencias";
import { gastoEntre, resumir } from "@/lib/resumo";

/** Quantos meses fechados são necessários para ativar o modelo de série temporal. */
export const MINIMO_MESES_SERIE_TEMPORAL = 6;

/** O dia de referência do registro de erro mês a mês (aceite da Etapa 20). */
export const DIA_DO_REGISTRO = 15;

export interface ProjecaoSimples {
  mes: string;
  dia: number;
  dias: number;
  /** Despesas já pagas até `hoje` (variáveis + fixas já pagas). */
  pagosAteHojeCentavos: number;
  /** Parte estimada das despesas pagas até `hoje` que veio de contas fixas. */
  fixasPagasAteHojeCentavos: number;
  /** Gastos variáveis do dia a dia até `hoje`. */
  variaveisAteHojeCentavos: number;
  /** Ritmo diário dos gastos variáveis (centavos/dia). */
  ritmoDiarioCentavos: number;
  /** Projeção dos gastos variáveis para os dias restantes do mês. */
  variaveisRestantesCentavos: number;
  /** Parcelas ou despesas já lançadas como pagas no mês com data depois de `hoje`. */
  parcelasFuturasCentavos: number;
  /** Contas fixas ainda previstas (status === "previsto") no mês. */
  fixasPrevistasCentavos: number;
  /** Projeção total de fechamento do mês. */
  totalProjetadoCentavos: number;
}

/**
 * Projeção simples do mês em andamento (ou simulado num dia `corte` dentro de `mes`):
 * separa contas fixas vencidas dos gastos variáveis do dia a dia, projeta só os
 * variáveis pelo ritmo diário `(variáveis / dia) * diasRestantes`, e soma com o
 * já pago, as parcelas futuras do mês e as contas fixas ainda previstas.
 */
export function projetarMesSimples(
  lancamentosDoMes: readonly Lancamento[],
  recorrencias: readonly Recorrencia[],
  mes: string,
  corte: string,
): ProjecaoSimples | null {
  if (mesDe(corte) !== mes) return null;

  const dias = diasNoMes(mes);
  const dia = Number(corte.slice(8, 10));
  if (dia < 1 || dia > dias) return null;

  const inicioMes = `${mes}-01`;
  const fimMes = `${mes}-${String(dias).padStart(2, "0")}`;
  const resumo = resumir(lancamentosDoMes);

  const pagosAteHojeCentavos = gastoEntre(lancamentosDoMes, inicioMes, corte);
  const parcelasFuturasCentavos = Math.max(0, resumo.despesasCentavos - pagosAteHojeCentavos);
  const fixasPrevistasCentavos = resumo.despesasPrevistasCentavos;

  if (pagosAteHojeCentavos === 0 && parcelasFuturasCentavos === 0 && fixasPrevistasCentavos === 0) {
    return null;
  }

  // Contas fixas de gasto que vencem até o dia de corte: não se repetem todo dia
  let fixasAteCorte = 0;
  for (const r of recorrencias) {
    if (r.tipo === "despesa" && vencimentoNoMes(mes, r.dia) <= corte) {
      fixasAteCorte += r.valorCentavos;
    }
  }
  // Desconta o que venceu até o corte mas ainda está previsto (não foi pago ainda)
  let previstosAteCorte = 0;
  for (const l of lancamentosDoMes) {
    if (l.tipo === "despesa" && l.status === "previsto" && l.data >= inicioMes && l.data <= corte) {
      previstosAteCorte += l.valorCentavos;
    }
  }

  const fixasPagasAteHojeCentavos = Math.min(pagosAteHojeCentavos, Math.max(0, fixasAteCorte - previstosAteCorte));
  const variaveisAteHojeCentavos = Math.max(0, pagosAteHojeCentavos - fixasPagasAteHojeCentavos);
  const diasRestantes = dias - dia;
  const ritmoDiarioCentavos = Math.round(variaveisAteHojeCentavos / dia);
  const variaveisRestantesCentavos = Math.round((variaveisAteHojeCentavos * diasRestantes) / dia);
  const totalProjetadoCentavos =
    pagosAteHojeCentavos + parcelasFuturasCentavos + fixasPrevistasCentavos + variaveisRestantesCentavos;

  void fimMes;
  return {
    mes,
    dia,
    dias,
    pagosAteHojeCentavos,
    fixasPagasAteHojeCentavos,
    variaveisAteHojeCentavos,
    ritmoDiarioCentavos,
    variaveisRestantesCentavos,
    parcelasFuturasCentavos,
    fixasPrevistasCentavos,
    totalProjetadoCentavos,
  };
}

export interface PontoHistorico {
  mes: string;
  /** Fechamento real do mês (despesas pagas). */
  fechamentoCentavos: number;
  /** Quanto tinha sido pago até o dia de corte (ex.: dia 15). */
  ateOCorteCentavos: number;
}

/**
 * Modelo de série temporal (suavização exponencial dupla de Holt + ajuste pelo
 * perfil intra-mês) para prever o fechamento do mês quando existem 6+ meses
 * fechados de histórico anterior. Puro em TypeScript, determinístico e sem
 * biblioteca externa.
 */
export function projetarSerieTemporal(
  historico: readonly PontoHistorico[],
  opcoes: {
    dia: number;
    dias: number;
    ateOCorteAtualCentavos: number;
    pisoCentavos: number;
  },
): number | null {
  const validos = historico.filter((p) => p.fechamentoCentavos > 0);
  if (validos.length < MINIMO_MESES_SERIE_TEMPORAL) return null;

  // 1. Suavização exponencial dupla (Holt): captura nível e tendência sem explodir
  const alpha = 0.4;
  const beta = 0.2;
  let nivel = validos[0].fechamentoCentavos;
  let tendencia = validos[1].fechamentoCentavos - validos[0].fechamentoCentavos;
  for (let i = 1; i < validos.length; i++) {
    const observado = validos[i].fechamentoCentavos;
    const nivelAnterior = nivel;
    nivel = alpha * observado + (1 - alpha) * (nivel + tendencia);
    tendencia = beta * (nivel - nivelAnterior) + (1 - beta) * tendencia;
  }
  const previsaoHolt = Math.max(0, nivel + tendencia);

  // 2. Perfil intra-mês: quanto normalmente já saiu até este dia nos meses anteriores
  const fracoes = validos
    .map((p) => p.ateOCorteCentavos / p.fechamentoCentavos)
    .filter((f) => f >= 0.15 && f <= 1);
  const fracaoMedia = fracoes.length > 0 ? fracoes.reduce((s, f) => s + f, 0) / fracoes.length : null;

  let combinado = previsaoHolt;
  if (fracaoMedia && opcoes.ateOCorteAtualCentavos > 0) {
    const implicitoPeloMes = opcoes.ateOCorteAtualCentavos / fracaoMedia;
    // Peso do mês atual cresce conforme o mês avança (até 50% no fim do mês)
    const pesoAtual = Math.min(0.5, (opcoes.dia / opcoes.dias) * 0.5);
    combinado = (1 - pesoAtual) * previsaoHolt + pesoAtual * implicitoPeloMes;
  }

  return Math.max(opcoes.pisoCentavos, Math.round(combinado));
}

/**
 * Reconstroi o conjunto de lançamentos exatamente como o app enxergava no dia
 * de corte (ex.: dia 15) de um mês que já fechou, sem vazamento de dados futuros:
 * - Gastos pagos até `corte` permanecem como pagos;
 * - Parcelas futuras (`parcela !== null` com `data > corte`) permanecem como conhecidas;
 * - Contas fixas que vencem depois de `corte` entram como `previsto` (valor da recorrência);
 * - Gastos variáveis da segunda metade do mês ficam escondidos.
 */
function lancamentosComoNoCorte(
  lancamentosDoMes: readonly Lancamento[],
  recorrencias: readonly Recorrencia[],
  mes: string,
  corte: string,
): Lancamento[] {
  const visiveis = lancamentosDoMes.filter(
    (l) => l.tipo === "despesa" && l.status === "pago" && (l.data <= corte || l.parcela !== null),
  );

  const previstosDepois: Lancamento[] = recorrencias
    .filter((r) => r.tipo === "despesa" && vencimentoNoMes(mes, r.dia) > corte)
    .map((r, indice) => ({
      id: `sim-prev-${mes}-${indice}`,
      tipo: "despesa",
      valorCentavos: r.valorCentavos,
      data: vencimentoNoMes(mes, r.dia),
      descricao: r.descricao,
      categoriaId: r.categoriaId,
      contaId: r.contaId,
      pagoPor: r.pagoPor,
      status: "previsto",
      parcela: null,
      tags: [],
    }));

  return [...visiveis, ...previstosDepois];
}

export interface RegistroDoMes {
  mes: string;
  fechamentoRealCentavos: number;
  previstoSimplesCentavos: number;
  /** Positivo = previu acima do real; negativo = previu abaixo. */
  erroSimplesCentavos: number;
  /** Erro absoluto percentual (ex.: 0.08 = 8%). */
  erroSimplesPercentual: number;
  /** Só disponível quando havia 6+ meses fechados antes deste mês. */
  previstoSerieTemporalCentavos: number | null;
  erroSerieTemporalCentavos: number | null;
  erroSerieTemporalPercentual: number | null;
}

export interface MetricasDoModelo {
  meses: number;
  /** Erro médio absoluto em centavos (MAE). */
  maeCentavos: number;
  /** Erro médio absoluto percentual (MAPE, ex.: 0.06 = 6%). */
  mape: number;
}

export interface AvaliacaoDasPrevisoes {
  /** Previsão do mês atual (em andamento) pela projeção simples, ou null se vazio. */
  atualSimples: ProjecaoSimples | null;
  /** Previsão do mês atual pelo modelo de série temporal (só com 6+ meses fechados). */
  atualSerieTemporalCentavos: number | null;
  /** Quantos meses fechados existem no histórico analisado. */
  mesesFechados: number;
  /** Registro mês a mês (do mais recente para o mais antigo) do erro no dia 15 vs. fechamento real. */
  registros: RegistroDoMes[];
  /** Erro médio da projeção simples em todos os meses fechados. */
  metricasSimples: MetricasDoModelo | null;
  /** Comparativo justo nos meses em que havia 6+ meses anteriores para a série temporal. */
  comparativoSerieTemporal: {
    simples: MetricasDoModelo;
    serieTemporal: MetricasDoModelo;
  } | null;
}

function resumirMetricas(erros: { absCentavos: number; absPct: number }[]): MetricasDoModelo | null {
  if (erros.length === 0) return null;
  const maeCentavos = Math.round(erros.reduce((s, e) => s + e.absCentavos, 0) / erros.length);
  const mape = erros.reduce((s, e) => s + e.absPct, 0) / erros.length;
  return { meses: erros.length, maeCentavos, mape };
}

/**
 * Calcula a previsão do mês atual e o histórico mês a mês do erro da previsão
 * do dia 15 contra o fechamento real (walk-forward, sem vazamento futuro),
 * comparando a projeção simples com o modelo de série temporal quando há 6+ meses.
 */
export function avaliarPrevisoesDoDia15(
  todosLancamentos: readonly Lancamento[],
  recorrencias: readonly Recorrencia[],
  hoje: string,
): AvaliacaoDasPrevisoes {
  const mesAtual = mesDe(hoje);
  const porMes = new Map<string, Lancamento[]>();
  for (const l of todosLancamentos) {
    const m = mesDe(l.data);
    const lista = porMes.get(m);
    if (lista) lista.push(l);
    else porMes.set(m, [l]);
  }

  const mesesFechadosOrdenados = [...porMes.keys()]
    .filter((m) => m < mesAtual && resumir(porMes.get(m)!).despesasCentavos > 0)
    .sort();

  const registrosCronologicos: RegistroDoMes[] = [];
  const historicoDia15: PontoHistorico[] = [];

  for (const mes of mesesFechadosOrdenados) {
    const doMes = porMes.get(mes)!;
    const fechamentoRealCentavos = resumir(doMes).despesasCentavos;
    const corte = `${mes}-${String(DIA_DO_REGISTRO).padStart(2, "0")}`;
    const simulados = lancamentosComoNoCorte(doMes, recorrencias, mes, corte);
    const simples = projetarMesSimples(simulados, recorrencias, mes, corte);
    const previstoSimplesCentavos = simples?.totalProjetadoCentavos ?? 0;
    const ateOCorteCentavos = gastoEntre(doMes, `${mes}-01`, corte);

    const erroSimplesCentavos = previstoSimplesCentavos - fechamentoRealCentavos;
    const erroSimplesPercentual = Math.abs(erroSimplesCentavos) / fechamentoRealCentavos;

    const piso = simples
      ? simples.pagosAteHojeCentavos + simples.parcelasFuturasCentavos + simples.fixasPrevistasCentavos
      : ateOCorteCentavos;
    const previstoSerieTemporalCentavos = projetarSerieTemporal(historicoDia15, {
      dia: DIA_DO_REGISTRO,
      dias: diasNoMes(mes),
      ateOCorteAtualCentavos: ateOCorteCentavos,
      pisoCentavos: piso,
    });
    const erroSerieTemporalCentavos =
      previstoSerieTemporalCentavos === null ? null : previstoSerieTemporalCentavos - fechamentoRealCentavos;
    const erroSerieTemporalPercentual =
      erroSerieTemporalCentavos === null ? null : Math.abs(erroSerieTemporalCentavos) / fechamentoRealCentavos;

    registrosCronologicos.push({
      mes,
      fechamentoRealCentavos,
      previstoSimplesCentavos,
      erroSimplesCentavos,
      erroSimplesPercentual,
      previstoSerieTemporalCentavos,
      erroSerieTemporalCentavos,
      erroSerieTemporalPercentual,
    });

    historicoDia15.push({ mes, fechamentoCentavos: fechamentoRealCentavos, ateOCorteCentavos });
  }

  // Previsão do mês atual (usando o dia de hoje)
  const doMesAtual = porMes.get(mesAtual) ?? [];
  const atualSimples = projetarMesSimples(doMesAtual, recorrencias, mesAtual, hoje);
  const diaHoje = Number(hoje.slice(8, 10));
  const historicoDiaAtual: PontoHistorico[] = mesesFechadosOrdenados.map((mes) => {
    const doMes = porMes.get(mes)!;
    const diaNoMes = Math.min(diaHoje, diasNoMes(mes));
    const corte = `${mes}-${String(diaNoMes).padStart(2, "0")}`;
    return {
      mes,
      fechamentoCentavos: resumir(doMes).despesasCentavos,
      ateOCorteCentavos: gastoEntre(doMes, `${mes}-01`, corte),
    };
  });
  const atualSerieTemporalCentavos = atualSimples
    ? projetarSerieTemporal(historicoDiaAtual, {
        dia: diaHoje,
        dias: diasNoMes(mesAtual),
        ateOCorteAtualCentavos: atualSimples.pagosAteHojeCentavos,
        pisoCentavos:
          atualSimples.pagosAteHojeCentavos +
          atualSimples.parcelasFuturasCentavos +
          atualSimples.fixasPrevistasCentavos,
      })
    : null;

  const metricasSimples = resumirMetricas(
    registrosCronologicos.map((r) => ({
      absCentavos: Math.abs(r.erroSimplesCentavos),
      absPct: r.erroSimplesPercentual,
    })),
  );

  const comSerie = registrosCronologicos.filter((r) => r.erroSerieTemporalCentavos !== null);
  const comparativoSerieTemporal =
    comSerie.length > 0
      ? {
          simples: resumirMetricas(
            comSerie.map((r) => ({
              absCentavos: Math.abs(r.erroSimplesCentavos),
              absPct: r.erroSimplesPercentual,
            }))!,
          )!,
          serieTemporal: resumirMetricas(
            comSerie.map((r) => ({
              absCentavos: Math.abs(r.erroSerieTemporalCentavos!),
              absPct: r.erroSerieTemporalPercentual!,
            })),
          )!,
        }
      : null;

  return {
    atualSimples,
    atualSerieTemporalCentavos,
    mesesFechados: mesesFechadosOrdenados.length,
    registros: [...registrosCronologicos].reverse(),
    metricasSimples,
    comparativoSerieTemporal,
  };
}
