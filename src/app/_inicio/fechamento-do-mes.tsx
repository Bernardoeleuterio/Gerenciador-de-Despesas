import Link from "next/link";
import { botaoDiscreto, cartao } from "@/componentes/estilos";
import type { Categoria } from "@/lib/dados";
import { CHAVE_RESUMO_FECHADO, type Fechamento } from "@/lib/fechamento";
import { formatarReais, nomeDoMes } from "@/lib/formato";
import { mesAnterior, mesSeguinte } from "@/lib/meses";
import { fraseDaVariacao } from "@/lib/relatorios";

/**
 * Se o resumo do mês `AAAA-MM` já foi fechado neste aparelho — fechar um fecha
 * também os de antes. Quem fechou no celular dele ainda vê no do outro.
 */
export function resumoFechado(mes: string): boolean {
  try {
    const ate = window.localStorage.getItem(CHAVE_RESUMO_FECHADO);
    return ate !== null && ate >= mes;
  } catch {
    return false;
  }
}

export function guardarResumoFechado(mes: string): void {
  try {
    window.localStorage.setItem(CHAVE_RESUMO_FECHADO, mes);
  } catch {
    // Navegador sem armazenamento: o resumo volta na próxima abertura, até o dia 7
  }
}

/** "novembro de 2026" → "novembro": dentro de uma frase, o ano fica implícito. */
function soOMes(mes: string): string {
  return nomeDoMes(mes).split(" ")[0];
}

/**
 * O resumo do dia 1: como fechou o mês que acabou — o gasto, a variação contra
 * o anterior e onde mais saiu — e quanto as contas fixas do mês novo somam.
 * Aparece sozinho na tela inicial nos primeiros dias do mês, até alguém fechar.
 */
export function FechamentoDoMes(props: { fechamento: Fechamento; categorias: Categoria[]; onFechar: () => void }) {
  const { fechamento, categorias, onFechar } = props;
  const { mes, despesasCentavos, anteriorCentavos, maiores, contasFixas } = fechamento;
  const nome = soOMes(mes);
  const anterior = soOMes(mesAnterior(mes));
  const categoria = new Map(categorias.map((item) => [item.id, item]));
  const totalDasFixas = contasFixas.reduce((soma, conta) => soma + conta.valorCentavos, 0);

  return (
    <section aria-labelledby="resumo-do-mes-que-fechou" className={`${cartao} flex flex-col gap-5`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="resumo-do-mes-que-fechou" className="text-sm font-medium text-zinc-500">
            Resumo de {nome}
          </h2>
          <p className="mt-1 text-3xl leading-tight font-semibold tracking-tight tabular-nums">
            {formatarReais(despesasCentavos)}
          </p>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Gasto em {nome}.{" "}
            {anteriorCentavos === null
              ? `Sem lançamentos em ${anterior} para comparar.`
              : fraseDaVariacao(despesasCentavos, anteriorCentavos, `em ${anterior}`)}
          </p>
        </div>
        <button
          type="button"
          aria-label={`Fechar o resumo de ${nome}`}
          onClick={onFechar}
          className="-mt-2 -mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-zinc-900 dark:hover:bg-zinc-800 dark:focus-visible:outline-zinc-100"
        >
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div>
        <h3 id="resumo-onde-mais-saiu" className="text-sm font-medium text-zinc-500">
          Onde mais saiu
        </h3>
        <ul aria-labelledby="resumo-onde-mais-saiu" className="mt-2 flex flex-col gap-1.5">
          {maiores.map(({ categoriaId, totalCentavos }) => (
            <li key={categoriaId} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">
                <span aria-hidden className="mr-2">
                  {categoria.get(categoriaId)?.icone ?? "📦"}
                </span>
                {categoria.get(categoriaId)?.nome ?? "Sem categoria"}
              </span>
              <span className="shrink-0 tabular-nums">{formatarReais(totalCentavos)}</span>
            </li>
          ))}
        </ul>
      </div>

      {contasFixas.length > 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Em {soOMes(mesSeguinte(mes))},{" "}
          {contasFixas.length === 1
            ? `1 conta fixa soma ${formatarReais(totalDasFixas)}.`
            : `${contasFixas.length} contas fixas somam ${formatarReais(totalDasFixas)}.`}
        </p>
      )}

      <Link href={`/relatorios?mes=${mes}`} className={`${botaoDiscreto} -my-2 -ml-3 self-start`}>
        Ver {nome} nos relatórios
      </Link>
    </section>
  );
}
