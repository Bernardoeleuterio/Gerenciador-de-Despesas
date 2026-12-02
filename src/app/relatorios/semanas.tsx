"use client";

import { useId, useState } from "react";
import type { Categoria } from "@/lib/dados";
import { formatarReais, tituloDoDia } from "@/lib/formato";
import { somarDias } from "@/lib/lancamento-rapido/datas";
import type { Semana } from "@/lib/resumo";
import { Barra } from "./barras-do-relatorio";

const MES = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });

function nomeDoMesDoDia(dia: string): string {
  const [ano, mes, numero] = dia.split("-").map(Number);
  return MES.format(new Date(Date.UTC(ano, mes - 1, numero)));
}

/** "1 a 6 de dezembro"; a semana de um dia só, "30 de novembro". */
export function nomeDaSemana(semana: Pick<Semana, "inicio" | "fim">): string {
  const primeiro = Number(semana.inicio.slice(8, 10));
  const ultimo = Number(semana.fim.slice(8, 10));
  const mes = nomeDoMesDoDia(semana.inicio);
  return primeiro === ultimo ? `${primeiro} de ${mes}` : `${primeiro} a ${ultimo} de ${mes}`;
}

/**
 * A semana contra os mesmos dias da semana anterior: "R$ 300,00 a mais que
 * na semana anterior." — a de hoje, "Até hoje, …"; a cortada pelo mês, "que
 * nos mesmos dias da semana anterior".
 */
export function fraseDaSemana(semana: Semana): string {
  const { comparacao } = semana;
  if (!comparacao) return "Ainda não chegou.";
  const inteira = comparacao.ate === semana.fim && somarDias(semana.inicio, 6) === semana.fim;
  const ateHoje = comparacao.ate !== semana.fim;
  const alvo = inteira ? "na semana anterior" : "nos mesmos dias da semana anterior";
  const diferenca = comparacao.estaCentavos - comparacao.anteriorCentavos;
  const frase =
    diferenca === 0
      ? `o mesmo que ${alvo}.`
      : `${formatarReais(Math.abs(diferenca))} a ${diferenca > 0 ? "mais" : "menos"} que ${alvo}.`;
  if (ateHoje) return `Até hoje, ${frase}`;
  return frase.charAt(0).toUpperCase() + frase.slice(1);
}

/**
 * O mês semana a semana, de segunda a domingo: quanto saiu em cada uma, a
 * comparação com a semana anterior e, tocando, os gastos dela dia a dia. As
 * semanas somam o gasto do mês.
 */
export function Semanas(props: { semanas: Semana[]; categorias: Categoria[]; hoje: string }) {
  const { semanas, categorias, hoje } = props;
  const id = useId();
  const [aberta, setAberta] = useState<string | null>(null);
  const maior = Math.max(1, ...semanas.map((semana) => semana.despesasCentavos));
  const categoria = new Map(categorias.map((item) => [item.id, item]));

  return (
    <section aria-labelledby={`${id}-titulo`} className="flex flex-col gap-3">
      <h3 id={`${id}-titulo`} className="text-sm font-medium text-zinc-500">
        Por semana
      </h3>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        De segunda a domingo. Cada semana se compara com os mesmos dias da semana anterior; toque numa para ver os
        gastos dela.
      </p>
      <ul className="flex flex-col gap-1">
        {semanas.map((semana) => {
          const nome = nomeDaSemana(semana);
          const estaAberta = aberta === semana.inicio;
          const temGasto = semana.dias.length > 0;
          const conteudo = (
            <>
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">{nome}</span>
                <span className="flex shrink-0 items-baseline gap-2">
                  <span className="font-medium tabular-nums">{formatarReais(semana.despesasCentavos)}</span>
                  {temGasto && (
                    <svg
                      aria-hidden
                      viewBox="0 0 16 16"
                      className={`size-4 self-center text-zinc-500 transition-transform motion-reduce:transition-none ${estaAberta ? "rotate-180" : ""}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    >
                      <path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </span>
              </span>
              <Barra
                centavos={semana.despesasCentavos}
                depoisDeHojeCentavos={semana.dias
                  .filter((dia) => dia.data > hoje)
                  .reduce((soma, dia) => soma + dia.despesasCentavos, 0)}
                maior={maior}
              />
              <span className="mt-1 block text-sm text-zinc-600 dark:text-zinc-400">{fraseDaSemana(semana)}</span>
            </>
          );
          return (
            <li key={semana.inicio}>
              {temGasto ? (
                <button
                  type="button"
                  aria-expanded={estaAberta}
                  aria-controls={`${id}-${semana.inicio}`}
                  onClick={() => setAberta(estaAberta ? null : semana.inicio)}
                  className="-mx-3 block w-[calc(100%+1.5rem)] rounded-lg px-3 py-2 text-left hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-zinc-900 dark:hover:bg-zinc-900 dark:focus-visible:outline-zinc-100"
                >
                  {conteudo}
                </button>
              ) : (
                <div className="py-2">{conteudo}</div>
              )}
              {temGasto && (
                <div id={`${id}-${semana.inicio}`} hidden={!estaAberta} className="mt-1 mb-3 flex flex-col gap-3">
                  {semana.dias.map((dia) => (
                    <div key={dia.data}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <h4 id={`${id}-${dia.data}`} className="font-semibold">
                          {tituloDoDia(dia.data, hoje)}
                        </h4>
                        <p className="text-zinc-500 tabular-nums">
                          <span className="sr-only">Gasto no dia: </span>
                          {formatarReais(dia.despesasCentavos)}
                        </p>
                      </div>
                      <ul aria-labelledby={`${id}-${dia.data}`} className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {dia.lancamentos.map((lancamento) => (
                          <li key={lancamento.id} className="flex items-baseline justify-between gap-3 py-2">
                            <span className="min-w-0 truncate">
                              <span aria-hidden className="mr-2">
                                {categoria.get(lancamento.categoriaId)?.icone ?? "📦"}
                              </span>
                              {lancamento.descricao}
                              {lancamento.parcela && (
                                <>
                                  <span className="sr-only">
                                    , parcela {lancamento.parcela.numero} de {lancamento.parcela.total}
                                  </span>
                                  <span aria-hidden className="ml-1.5 text-sm text-zinc-500 tabular-nums">
                                    {lancamento.parcela.numero}/{lancamento.parcela.total}
                                  </span>
                                </>
                              )}
                            </span>
                            <span className="shrink-0 tabular-nums">{formatarReais(lancamento.valorCentavos)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
