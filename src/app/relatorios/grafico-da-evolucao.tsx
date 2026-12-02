"use client";

import { useState } from "react";
import { comMaiuscula, formatarReais, nomeDoMes } from "@/lib/formato";
import { escalaDoEixo, rotuloDaMarca } from "@/lib/relatorios";
import type { GastoDoMes } from "@/lib/resumo";

/** A altura da área das colunas, em px (o eixo dos meses fica embaixo, fora dela). */
const ALTURA = 168;

const MES_CURTO = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });

/** "2026-11" → "nov". */
function mesCurto(mes: string): string {
  const [ano, numero] = mes.split("-").map(Number);
  return MES_CURTO.format(new Date(Date.UTC(ano, numero - 1, 1))).replace(".", "");
}

/** "Novembro de 2026", e "Dezembro de 2026, até hoje" no mês que ainda não acabou. */
function nomeNaLeitura(mes: string, mesDeHoje: string): string {
  return `${comMaiuscula(nomeDoMes(mes))}${mes === mesDeHoje ? ", até hoje" : ""}`;
}

/** O gasto do mês e quanto dele tem data depois de hoje (como as parcelas que vêm). */
export interface MesDaEvolucao extends GastoDoMes {
  depoisDeHojeCentavos: number;
}

/**
 * A evolução do gasto, mês a mês: uma coluna por mês, numa cor só, com o mês
 * escolhido em destaque (os outros em cinza). Tocar numa coluna escolhe o mês
 * — a tela inteira passa a ser dele. Apontar (ou focar) uma coluna mostra o
 * valor dela na linha de baixo, e a tabela embaixo tem todos os números. O
 * que tem data depois de hoje fica listrado, no alto da coluna.
 */
export function GraficoDaEvolucao(props: {
  meses: MesDaEvolucao[];
  selecionado: string;
  mesDeHoje: string;
  onEscolher: (mes: string) => void;
}) {
  const { meses, selecionado, mesDeHoje, onEscolher } = props;
  const [apontado, setApontado] = useState<string | null>(null);
  const { tetoCentavos, marcas } = escalaDoEixo(Math.max(...meses.map((mes) => mes.despesasCentavos)));
  const lido = meses.find((mes) => mes.mes === (apontado ?? selecionado));
  const altura = (centavos: number) => `${(centavos / tetoCentavos) * 100}%`;

  return (
    <figure className="flex flex-col gap-2">
      <div className="mt-2 flex gap-2">
        {/* O eixo dos valores: marcas redondas, em reais */}
        <div aria-hidden className="relative w-11 shrink-0 text-right text-xs text-zinc-500 tabular-nums" style={{ height: ALTURA }}>
          {marcas.map((marca) => (
            <span key={marca} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: altura(marca) }}>
              {rotuloDaMarca(marca, tetoCentavos)}
            </span>
          ))}
        </div>

        <div className="relative min-w-0 flex-1" style={{ height: ALTURA }}>
          {/* As linhas de grade: finas e apagadas; a do zero, um tom mais forte */}
          {marcas.map((marca) => (
            <div
              key={marca}
              aria-hidden
              className={`absolute inset-x-0 h-px ${marca === 0 ? "bg-zinc-300 dark:bg-zinc-600" : "bg-zinc-200 dark:bg-zinc-800"}`}
              style={{ bottom: altura(marca) }}
            />
          ))}
          <div className="absolute inset-0 flex items-end">
            {meses.map((mes) => {
              const escolhido = mes.mes === selecionado;
              const depois = Math.min(mes.depoisDeHojeCentavos, mes.despesasCentavos);
              const ate = mes.despesasCentavos - depois;
              return (
                // A coluna inteira é o alvo do toque, não só a barra
                <button
                  key={mes.mes}
                  type="button"
                  aria-pressed={escolhido}
                  aria-label={`${nomeNaLeitura(mes.mes, mesDeHoje)}: ${formatarReais(mes.despesasCentavos)}`}
                  onClick={() => onEscolher(mes.mes)}
                  onPointerEnter={() => setApontado(mes.mes)}
                  onPointerLeave={() => setApontado(null)}
                  onFocus={() => setApontado(mes.mes)}
                  onBlur={() => setApontado(null)}
                  className="group flex h-full min-w-0 flex-1 items-end justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-zinc-100"
                >
                  {mes.despesasCentavos > 0 && (
                    // A cor vem do texto: a parte cheia e as listras usam a mesma
                    <span
                      aria-hidden
                      className={`flex w-[min(24px,70%)] flex-col gap-0.5 ${
                        escolhido
                          ? "text-[#257de0] dark:text-[#338ced]"
                          : "text-zinc-300 group-hover:text-zinc-400 dark:text-zinc-600 dark:group-hover:text-zinc-500"
                      }`}
                      style={{ height: altura(mes.despesasCentavos) }}
                    >
                      {depois > 0 && (
                        <span className="block min-h-1 rounded-t-[4px] bg-current/20 listrado" style={{ flex: `${depois} 1 0` }} />
                      )}
                      {ate > 0 && (
                        <span
                          className={`block min-h-1 bg-current ${depois > 0 ? "" : "rounded-t-[4px]"}`}
                          style={{ flex: `${ate} 1 0` }}
                        />
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Os meses, embaixo de cada coluna */}
      <div aria-hidden className="flex gap-2 text-xs text-zinc-500">
        <div className="w-11 shrink-0" />
        <div className="flex min-w-0 flex-1">
          {meses.map((mes) => (
            <span
              key={mes.mes}
              className={`min-w-0 flex-1 text-center ${mes.mes === selecionado ? "font-semibold text-zinc-900 dark:text-zinc-100" : ""}`}
            >
              {mesCurto(mes.mes)}
            </span>
          ))}
        </div>
      </div>

      <figcaption aria-live="polite" className="text-sm text-zinc-600 dark:text-zinc-400">
        {lido && (
          <>
            {nomeNaLeitura(lido.mes, mesDeHoje)}:{" "}
            <span className="font-medium text-zinc-900 tabular-nums dark:text-zinc-100">
              {formatarReais(lido.despesasCentavos)}
            </span>
          </>
        )}
      </figcaption>
    </figure>
  );
}

/** A tabela da evolução: os mesmos números do gráfico, para ler sem ele. */
export function TabelaDaEvolucao(props: { meses: GastoDoMes[]; mesDeHoje: string }) {
  const { meses, mesDeHoje } = props;
  return (
    <details className="group text-sm">
      <summary className="w-fit cursor-pointer rounded-md py-2 font-medium text-zinc-700 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100 dark:focus-visible:outline-zinc-100">
        Ver os números
      </summary>
      <table className="mt-2 w-full">
        <caption className="sr-only">Gasto de cada mês</caption>
        <thead>
          <tr className="text-left text-zinc-500">
            <th scope="col" className="py-1.5 font-normal">
              Mês
            </th>
            <th scope="col" className="py-1.5 text-right font-normal">
              Gasto
            </th>
            <th scope="col" className="py-1.5 text-right font-normal">
              Contra o anterior
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {meses.map((mes, indice) => {
            const anterior = indice > 0 ? meses[indice - 1].despesasCentavos : null;
            const diferenca = anterior === null ? null : mes.despesasCentavos - anterior;
            return (
              <tr key={mes.mes}>
                <th scope="row" className="py-1.5 text-left font-normal">
                  {nomeNaLeitura(mes.mes, mesDeHoje)}
                </th>
                <td className="py-1.5 text-right tabular-nums">{formatarReais(mes.despesasCentavos)}</td>
                <td className="py-1.5 text-right text-zinc-600 tabular-nums dark:text-zinc-400">
                  {diferenca === null ? "—" : `${diferenca > 0 ? "+" : diferenca < 0 ? "−" : ""}${formatarReais(Math.abs(diferenca))}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
