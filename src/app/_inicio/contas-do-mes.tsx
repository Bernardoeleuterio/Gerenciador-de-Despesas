import type { Categoria, Lancamento } from "@/lib/dados";
import { formatarReais } from "@/lib/formato";
import { quandoVence, type Urgencia } from "@/lib/recorrencias";

/** A cor de cada urgência: o texto já diz o que é; a cor só ajuda a achar. */
const SELO: Record<Exclude<Urgencia, null>, string> = {
  venceu: "bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/50 dark:text-red-200 dark:ring-red-900",
  hoje: "bg-amber-50 text-amber-900 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-100 dark:ring-amber-800",
  amanha: "bg-amber-50 text-amber-900 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-100 dark:ring-amber-800",
};

/**
 * As contas fixas do mês que ainda não foram pagas (e as receitas que ainda
 * não entraram), da que vence primeiro para a última. É o lembrete de
 * vencimento: o que venceu, vence hoje ou amanhã ganha um selo. Tocar numa
 * abre a folha de marcar como paga.
 */
export function ContasDoMes(props: {
  previstos: Lancamento[];
  categorias: Categoria[];
  hoje: string;
  onAbrir: (lancamento: Lancamento) => void;
}) {
  const { previstos, categorias, hoje, onAbrir } = props;
  const pelaData = [...previstos].sort((a, b) => a.data.localeCompare(b.data) || a.descricao.localeCompare(b.descricao, "pt-BR"));
  const aPagar = pelaData.filter((lancamento) => lancamento.tipo === "despesa");
  const aReceber = pelaData.filter((lancamento) => lancamento.tipo === "receita");

  return (
    <section aria-labelledby="contas-do-mes" className="flex flex-col gap-6">
      <h2 id="contas-do-mes" className="sr-only">
        Contas do mês
      </h2>
      {aPagar.length > 0 && (
        <Grupo titulo="A pagar" chave="a-pagar" lancamentos={aPagar} categorias={categorias} hoje={hoje} onAbrir={onAbrir} />
      )}
      {aReceber.length > 0 && (
        <Grupo
          titulo="A receber"
          chave="a-receber"
          lancamentos={aReceber}
          categorias={categorias}
          hoje={hoje}
          onAbrir={onAbrir}
        />
      )}
    </section>
  );
}

function Grupo(props: {
  titulo: string;
  chave: string;
  lancamentos: Lancamento[];
  categorias: Categoria[];
  hoje: string;
  onAbrir: (lancamento: Lancamento) => void;
}) {
  const { titulo, chave, lancamentos, categorias, hoje, onAbrir } = props;
  const categoria = new Map(categorias.map((item) => [item.id, item]));
  const total = lancamentos.reduce((soma, lancamento) => soma + lancamento.valorCentavos, 0);
  const id = `contas-${chave}`;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={id} className="text-sm font-medium text-zinc-500">
          {titulo}
        </h3>
        <p className="text-sm text-zinc-500 tabular-nums">
          <span className="sr-only">Total: </span>
          {formatarReais(total)}
        </p>
      </div>
      <ul aria-labelledby={id} className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {lancamentos.map((lancamento) => {
          const daCategoria = categoria.get(lancamento.categoriaId);
          const { texto, urgencia } = quandoVence(lancamento, hoje);
          const receita = lancamento.tipo === "receita";
          return (
            <li key={lancamento.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => onAbrir(lancamento)}
                className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-3 text-left hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900 dark:hover:bg-zinc-900 dark:focus-visible:outline-zinc-100"
              >
                <span className="sr-only">{receita ? "Receber: " : "Pagar: "}</span>
                {/* Ainda não aconteceu: o ícone vem contornado, não cheio */}
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-full border border-dashed border-zinc-300 text-lg dark:border-zinc-700"
                >
                  {daCategoria?.icone ?? "📦"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{lancamento.descricao}</span>
                  {urgencia ? (
                    <span
                      className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${SELO[urgencia]}`}
                    >
                      {texto}
                    </span>
                  ) : (
                    <span className="block truncate text-sm text-zinc-500">{texto}</span>
                  )}
                </span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${receita ? "text-emerald-700 dark:text-emerald-400" : ""}`}
                >
                  {receita ? `+ ${formatarReais(lancamento.valorCentavos)}` : formatarReais(lancamento.valorCentavos)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
