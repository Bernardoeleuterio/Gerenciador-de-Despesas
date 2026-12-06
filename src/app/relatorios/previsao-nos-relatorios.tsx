"use client";

import { cartao } from "@/componentes/estilos";
import type { Lancamento, Recorrencia } from "@/lib/dados";
import { comMaiuscula, formatarReais, nomeDoMes } from "@/lib/formato";
import {
  DIA_DO_REGISTRO,
  MINIMO_MESES_SERIE_TEMPORAL,
  avaliarPrevisoesDoDia15,
} from "@/lib/previsao";

function formatarErro(erroCentavos: number, pct: number): string {
  const sinal = erroCentavos > 0 ? "+" : erroCentavos < 0 ? "−" : "";
  const pctArredondado = Math.round(pct * 100);
  return `${sinal}${formatarReais(Math.abs(erroCentavos))} (${sinal}${pctArredondado}%)`;
}

function formatarMape(mape: number): string {
  return `${Math.round(mape * 100)}%`;
}

function nomeCurtoDoMes(mes: string): string {
  const [nome, , ano] = nomeDoMes(mes).split(" ");
  return `${comMaiuscula(nome.slice(0, 3))}/${ano.slice(2)}`;
}

/**
 * Seção de previsão do mês nos Relatórios: detalha a projeção simples do mês
 * atual, compara com o modelo de série temporal quando há 6+ meses fechados e
 * registra mês a mês o erro da previsão do dia 15 contra o fechamento real.
 */
export function PrevisaoNosRelatorios(props: {
  lancamentos: readonly Lancamento[];
  recorrencias: readonly Recorrencia[];
  hoje: string;
}) {
  const { lancamentos, recorrencias, hoje } = props;
  const avaliacao = avaliarPrevisoesDoDia15(lancamentos, recorrencias, hoje);
  const { atualSimples, atualSerieTemporalCentavos, mesesFechados, registros, metricasSimples, comparativoSerieTemporal } =
    avaliacao;

  if (!atualSimples && registros.length === 0) return null;

  const diasRestantes = atualSimples ? atualSimples.dias - atualSimples.dia : 0;

  return (
    <section id="previsao" aria-labelledby="titulo-previsao" className="flex flex-col gap-4 scroll-mt-16">
      <div>
        <h3 id="titulo-previsao" className="text-sm font-medium text-zinc-500">
          Previsão do mês
        </h3>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Ritmo diário dos gastos variáveis somado às contas fixas ainda previstas — e o histórico de erro da previsão
          do dia {DIA_DO_REGISTRO} contra o fechamento real.
        </p>
      </div>

      {atualSimples && (
        <div className={`${cartao} flex flex-col gap-3`}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm text-zinc-600 dark:text-zinc-400">
              No ritmo atual, {nomeDoMes(atualSimples.mes).split(" ")[0]} fecha em
            </span>
            <span className="text-lg font-semibold tabular-nums">
              {formatarReais(atualSimples.totalProjetadoCentavos)}
            </span>
          </div>

          <dl className="flex flex-col gap-1 border-t border-zinc-200 pt-2.5 text-xs dark:border-zinc-800">
            <div className="flex justify-between gap-2">
              <dt className="text-zinc-500">Já pago até o dia {atualSimples.dia}</dt>
              <dd className="font-medium tabular-nums">{formatarReais(atualSimples.pagosAteHojeCentavos)}</dd>
            </div>
            {diasRestantes > 0 && (
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">
                  Variáveis projetados ({diasRestantes} {diasRestantes === 1 ? "dia" : "dias"} ×{" "}
                  {formatarReais(atualSimples.ritmoDiarioCentavos)}/dia)
                </dt>
                <dd className="font-medium tabular-nums">{formatarReais(atualSimples.variaveisRestantesCentavos)}</dd>
              </div>
            )}
            {atualSimples.fixasPrevistasCentavos > 0 && (
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Contas fixas ainda previstas</dt>
                <dd className="font-medium tabular-nums">{formatarReais(atualSimples.fixasPrevistasCentavos)}</dd>
              </div>
            )}
            {atualSimples.parcelasFuturasCentavos > 0 && (
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Parcelas já marcadas neste mês</dt>
                <dd className="font-medium tabular-nums">{formatarReais(atualSimples.parcelasFuturasCentavos)}</dd>
              </div>
            )}
            {atualSerieTemporalCentavos !== null && (
              <div className="mt-1 flex justify-between gap-2 border-t border-zinc-200 pt-2 dark:border-zinc-800">
                <dt className="text-zinc-600 dark:text-zinc-400">Modelo de série temporal ({mesesFechados} meses)</dt>
                <dd className="font-semibold tabular-nums">{formatarReais(atualSerieTemporalCentavos)}</dd>
              </div>
            )}
          </dl>

          {atualSerieTemporalCentavos === null && (
            <p className="text-xs text-zinc-500">
              O modelo de série temporal entra com {MINIMO_MESES_SERIE_TEMPORAL} meses fechados de histórico (hoje há{" "}
              {mesesFechados}).
            </p>
          )}
        </div>
      )}

      {comparativoSerieTemporal && (
        <div className={`${cartao} flex flex-col gap-2 text-xs`}>
          <p className="font-medium text-zinc-900 dark:text-zinc-100">
            Projeção simples vs. série temporal (nos últimos {comparativoSerieTemporal.simples.meses}{" "}
            {comparativoSerieTemporal.simples.meses === 1 ? "mês" : "meses"})
          </p>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Erro médio da projeção simples</span>
            <span className="font-medium tabular-nums">
              {formatarReais(comparativoSerieTemporal.simples.maeCentavos)} (
              {formatarMape(comparativoSerieTemporal.simples.mape)})
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Erro médio da série temporal</span>
            <span className="font-medium tabular-nums">
              {formatarReais(comparativoSerieTemporal.serieTemporal.maeCentavos)} (
              {formatarMape(comparativoSerieTemporal.serieTemporal.mape)})
            </span>
          </div>
        </div>
      )}

      {registros.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="text-xs font-medium text-zinc-500">
              Erro da previsão do dia {DIA_DO_REGISTRO} mês a mês
            </h4>
            {metricasSimples && (
              <span className="text-xs text-zinc-500 tabular-nums">
                Média: {formatarReais(metricasSimples.maeCentavos)} ({formatarMape(metricasSimples.mape)})
              </span>
            )}
          </div>
          <div className="overflow-x-auto rounded-2xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
                <tr>
                  <th className="px-3 py-2 font-medium">Mês</th>
                  <th className="px-3 py-2 text-right font-medium">Prev. dia {DIA_DO_REGISTRO}</th>
                  <th className="px-3 py-2 text-right font-medium">Fechamento</th>
                  <th className="px-3 py-2 text-right font-medium">Erro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {registros.map((r) => (
                  <tr key={r.mes}>
                    <td className="px-3 py-2 font-medium whitespace-nowrap">{nomeCurtoDoMes(r.mes)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                      {formatarReais(r.previstoSimplesCentavos)}
                      {r.previstoSerieTemporalCentavos !== null && (
                        <span className="block text-[10px] text-zinc-500">
                          série: {formatarReais(r.previstoSerieTemporalCentavos)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                      {formatarReais(r.fechamentoRealCentavos)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                      {formatarErro(r.erroSimplesCentavos, r.erroSimplesPercentual)}
                      {r.erroSerieTemporalCentavos !== null && r.erroSerieTemporalPercentual !== null && (
                        <span className="block text-[10px] text-zinc-500">
                          série: {formatarErro(r.erroSerieTemporalCentavos, r.erroSerieTemporalPercentual)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
