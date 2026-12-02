import Link from "next/link";
import { botaoDiscreto } from "@/componentes/estilos";
import { BarraDoLimite, fraseDaSituacao, fraseDoRitmo, LinhaDaSituacao } from "@/componentes/orcamento";
import type { Categoria, Lancamento, Orcamento, Recorrencia } from "@/lib/dados";
import { formatarReais } from "@/lib/formato";
import {
  orcamentoDasCategorias,
  porcentagemDoLimite,
  ritmoDoMes,
  situacaoDoLimite,
  totalDoOrcamento,
} from "@/lib/orcamento";

/** "Passou R$ 40,00 do limite" → "passou R$ 40,00 do limite": depois do nome e dos dois-pontos. */
function minuscula(frase: string): string {
  return frase.charAt(0).toLowerCase() + frase.slice(1);
}

/**
 * O orçamento na tela do mês, só quando a família tem algum limite: quanto já
 * foi do total, o ritmo (no mês de hoje) e as categorias que pedem atenção —
 * de 80% do limite em diante. O resto fica na tela do orçamento.
 */
export function OrcamentoDoMes(props: {
  lancamentos: Lancamento[];
  orcamentos: Orcamento[];
  recorrencias: Recorrencia[];
  categorias: Categoria[];
  mes: string;
  hoje: string;
}) {
  const { lancamentos, orcamentos, recorrencias, categorias, mes, hoje } = props;
  const linhas = orcamentoDasCategorias(lancamentos, orcamentos, mes, categorias);
  const total = totalDoOrcamento(linhas);
  if (total.limiteCentavos === 0) return null;

  const ritmo = ritmoDoMes(linhas, recorrencias, mes, hoje);
  const situacao = situacaoDoLimite(total.gastoCentavos, total.limiteCentavos);
  const pedemAtencao = linhas.filter((linha) => linha.situacao === "perto" || linha.situacao === "passou");
  const categoria = new Map(categorias.map((item) => [item.id, item]));

  return (
    <section aria-labelledby="orcamento-do-mes" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 id="orcamento-do-mes" className="text-sm font-medium text-zinc-500">
          Orçamento do mês
        </h2>
        <Link href="/orcamento" className={`${botaoDiscreto} -my-2 -mr-3`}>
          Ver orçamento
        </Link>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <p>
          <span className="font-medium tabular-nums">{formatarReais(total.gastoCentavos)}</span>
          <span className="text-zinc-600 dark:text-zinc-400"> de {formatarReais(total.limiteCentavos)}</span>
        </p>
        <p className="shrink-0 text-sm text-zinc-500 tabular-nums">
          {porcentagemDoLimite(total.gastoCentavos, total.limiteCentavos)}%
        </p>
      </div>
      <BarraDoLimite
        gastoCentavos={total.gastoCentavos}
        limiteCentavos={total.limiteCentavos}
        situacao={situacao}
        ritmo={ritmo ? ritmo.esperadoCentavos / total.limiteCentavos : undefined}
      />
      {ritmo && <p className="text-sm text-zinc-600 dark:text-zinc-400">{fraseDoRitmo(ritmo)}</p>}
      {pedemAtencao.length > 0 && (
        <ul aria-label="Categorias perto do limite" className="mt-1 flex flex-col gap-1">
          {pedemAtencao.map((linha) => (
            <li key={linha.categoriaId}>
              <LinhaDaSituacao situacao={linha.situacao!}>
                <span className="font-medium">{categoria.get(linha.categoriaId)?.nome ?? "Sem categoria"}</span>
                {": "}
                {minuscula(fraseDaSituacao(linha.gastoCentavos, linha.limiteCentavos!, linha.situacao!))}
              </LinhaDaSituacao>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
