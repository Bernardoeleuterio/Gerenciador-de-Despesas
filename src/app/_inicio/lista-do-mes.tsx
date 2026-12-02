import type { Categoria, Lancamento, Membro } from "@/lib/dados";
import { formatarReais, nomeDoMes, tituloDoDia } from "@/lib/formato";
import { mesDe } from "@/lib/meses";
import { agruparPorDia } from "@/lib/resumo";
import { escreverTags } from "@/lib/tags";

/**
 * Os gastos e as receitas do mês, dia a dia, do mais recente para o mais
 * antigo. Tocar num lançamento abre a edição. A receita aparece com "+" e em
 * verde; o total do dia é só do que se gastou. O previsto (a conta fixa ainda
 * não paga) não está aqui: fica nas contas do mês, até ser pago.
 */
export function ListaDoMes(props: {
  mes: string;
  lancamentos: Lancamento[];
  categorias: Categoria[];
  membros: Membro[];
  hoje: string;
  /** O que acabou de mudar: aparece destacado por um instante. */
  recente: string | null;
  onEditar: (lancamento: Lancamento) => void;
}) {
  const { mes, categorias, membros, hoje, recente, onEditar } = props;
  const lancamentos = props.lancamentos.filter((lancamento) => lancamento.status === "pago");
  const categoria = new Map(categorias.map((item) => [item.id, item]));
  const membro = new Map(membros.map((item) => [item.id, item]));
  // Numa família de uma pessoa só, "quem pagou" não diz nada
  const variasPessoas = membros.length > 1;

  if (lancamentos.length === 0) {
    return mes === mesDe(hoje) ? (
      <p className="py-6 text-zinc-500">
        Nenhum gasto ainda neste mês. Escreva no campo lá embaixo, por exemplo{" "}
        <span className="font-medium whitespace-nowrap text-zinc-700 dark:text-zinc-300">50 mercado</span>, e
        aperte Enter.
      </p>
    ) : (
      <p className="py-6 text-zinc-500">Nenhum gasto em {nomeDoMes(mes)}.</p>
    );
  }

  return (
    <section aria-labelledby="lista-do-mes" className="flex flex-col gap-4">
      <h2 id="lista-do-mes" className="sr-only">
        Gastos e receitas do mês
      </h2>
      {agruparPorDia(lancamentos).map((dia) => (
        <div key={dia.data}>
          {/* O dia fica preso no alto (abaixo da faixa da demo) enquanto os gastos dele passam */}
          <div className="sticky top-[var(--altura-faixa,0px)] z-[1] -mx-4 flex items-baseline justify-between gap-3 bg-background/95 px-4 py-2 backdrop-blur">
            <h3 id={`dia-${dia.data}`} className="text-sm font-semibold">
              {tituloDoDia(dia.data, hoje)}
            </h3>
            {/* Um dia só de receita (o salário caiu, ninguém gastou) não tem gasto a mostrar */}
            {dia.lancamentos.some((lancamento) => lancamento.tipo === "despesa") && (
              <p className="text-sm text-zinc-500 tabular-nums">
                <span className="sr-only">Gasto no dia: </span>
                {formatarReais(dia.despesasCentavos)}
              </p>
            )}
          </div>
          <ul aria-labelledby={`dia-${dia.data}`} className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {dia.lancamentos.map((lancamento) => {
              const daCategoria = categoria.get(lancamento.categoriaId);
              const quemPagou = lancamento.pagoPor ? membro.get(lancamento.pagoPor)?.apelido : undefined;
              const receita = lancamento.tipo === "receita";
              return (
                <li
                  key={lancamento.id}
                  className={`transition-colors duration-700 motion-reduce:transition-none ${
                    lancamento.id === recente ? "bg-emerald-50 dark:bg-emerald-950/40" : ""
                  }`}
                >
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => onEditar(lancamento)}
                    className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-3 text-left hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900 dark:hover:bg-zinc-900 dark:focus-visible:outline-zinc-100"
                  >
                    <span className="sr-only">{receita ? "Editar receita: " : "Editar: "}</span>
                    <span
                      aria-hidden
                      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-lg dark:bg-zinc-800"
                    >
                      {daCategoria?.icone ?? "📦"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-baseline gap-1.5">
                        <span className="truncate">{lancamento.descricao}</span>
                        {/* A parcela, como no extrato do cartão: "3/10", que não some quando a descrição é cortada */}
                        {lancamento.parcela && (
                          <>
                            <span className="sr-only">
                              , parcela {lancamento.parcela.numero} de {lancamento.parcela.total}
                            </span>
                            <span aria-hidden className="shrink-0 text-sm text-zinc-500 tabular-nums">
                              {lancamento.parcela.numero}/{lancamento.parcela.total}
                            </span>
                          </>
                        )}
                      </span>
                      <span className="block truncate text-sm text-zinc-500">
                        {daCategoria?.nome ?? "Sem categoria"}
                        {lancamento.tags.length > 0 && <span>{` · ${escreverTags(lancamento.tags)}`}</span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      {receita ? (
                        <span className="block font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                          {`+\u202f${formatarReais(lancamento.valorCentavos)}`}
                        </span>
                      ) : (
                        <span className="block font-semibold tabular-nums">{formatarReais(lancamento.valorCentavos)}</span>
                      )}
                      {variasPessoas && quemPagou && <span className="block text-sm text-zinc-500">{quemPagou}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
