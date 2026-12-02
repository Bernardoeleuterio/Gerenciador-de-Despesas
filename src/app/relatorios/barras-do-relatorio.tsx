import type { ReactNode } from "react";
import { formatarReais } from "@/lib/formato";

export interface LinhaDoRelatorio {
  chave: string;
  nome: string;
  icone?: string | null;
  centavos: number;
  /** A parte de `centavos` com data depois de hoje, como as parcelas que vêm: listrada na barra. */
  depoisDeHojeCentavos?: number;
  /**
   * Contra o mês anterior: a marca fina fica em `antes`, e a frase compara
   * `agora` com `antes` (no mês que não acabou, os dois vão até o mesmo dia).
   * Sem ela, a linha não compara.
   */
  comparacao?: { agoraCentavos: number; antesCentavos: number };
}

const PORCENTAGEM = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });

/** A cor das barras: uma só, sem bom nem ruim. */
export const COR_DA_BARRA = "text-[#257de0] dark:text-[#338ced]";

function parteDoMes(centavos: number, total: number): string {
  const parte = centavos / total;
  return parte < 0.005 ? "menos de 1% do gasto do mês" : `${PORCENTAGEM.format(parte)} do gasto do mês`;
}

/**
 * "R$ 120,00 a mais que em outubro." — ou o mesmo, ou nada lá. `contra` é o
 * com quê: "em outubro", ou "até o dia 11 de novembro". Os dois zerados só
 * acontecem no mês que não acabou (o gasto da linha ainda tem data adiante).
 */
export function fraseDaDiferenca(agora: number, antes: number, contra: string): string {
  const diferenca = agora - antes;
  if (agora === 0 && antes === 0) return `Nada até hoje, nem ${contra}.`;
  if (diferenca === 0) return `O mesmo que ${contra}.`;
  if (antes === 0) return `Nada ${contra}.`;
  return `${formatarReais(Math.abs(diferenca))} a ${diferenca > 0 ? "mais" : "menos"} que ${contra}.`;
}

/** O quadradinho listrado das legendas: "o que tem data depois de hoje". */
export function AmostraListrada(props: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-2.5 w-4 shrink-0 rounded-[2px] bg-current/20 listrado ${COR_DA_BARRA} ${props.className ?? ""}`}
    />
  );
}

/**
 * Uma barra deitada, a partir da esquerda: a parte cheia é o que tem data até
 * hoje, a listrada o que vem depois (como as parcelas). A marca fina, quando
 * tem, fica na mesma escala — e se compara com a parte cheia.
 */
export function Barra(props: { centavos: number; depoisDeHojeCentavos?: number; maior: number; marcaCentavos?: number }) {
  const { centavos, maior, marcaCentavos } = props;
  const depois = Math.min(props.depoisDeHojeCentavos ?? 0, centavos);
  const ate = centavos - depois;
  const parte = (valor: number) => `${(valor / maior) * 100}%`;
  return (
    <span aria-hidden className={`relative mt-1.5 flex h-2 gap-0.5 ${COR_DA_BARRA}`}>
      {ate > 0 && (
        <span
          className={`block h-full min-w-1 bg-current ${depois > 0 ? "" : "rounded-r-[4px]"}`}
          style={{ width: parte(ate) }}
        />
      )}
      {depois > 0 && (
        // Menos os 2px do vão, para a barra inteira terminar no total
        <span
          className="block h-full min-w-1 rounded-r-[4px] bg-current/20 listrado"
          style={{ width: ate > 0 ? `calc(${parte(depois)} - 2px)` : parte(depois) }}
        />
      )}
      {marcaCentavos !== undefined && marcaCentavos > 0 && (
        <span
          className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-zinc-900 dark:bg-zinc-100"
          style={{ left: `calc(${parte(marcaCentavos)} - 1px)` }}
        />
      )}
    </span>
  );
}

/**
 * Barras em ordem, da maior para a menor, numa cor só: nome e valor escritos,
 * a barra embaixo. Comparando com o mês anterior, uma marca fina mostra onde
 * ele estava (na mesma escala) e a frase diz a diferença. A barra só ilustra:
 * os números estão escritos.
 */
export function BarrasDoRelatorio(props: {
  id: string;
  titulo: string;
  linhas: LinhaDoRelatorio[];
  /** O gasto do mês: a parte de cada linha, para quem usa leitor de tela. */
  total: number;
  /** Com o quê as linhas se comparam: "em outubro", "até o dia 11 de novembro". */
  contra?: string;
  children?: ReactNode;
}) {
  const { id, titulo, linhas, total, contra, children } = props;
  const maior = Math.max(1, ...linhas.flatMap((linha) => [linha.centavos, linha.comparacao?.antesCentavos ?? 0]));

  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="text-sm font-medium text-zinc-500">
        {titulo}
      </h3>
      {children}
      <ul aria-labelledby={id} className="flex flex-col gap-3">
        {linhas.map((linha) => (
          <li key={linha.chave}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">
                {linha.icone && (
                  <span aria-hidden className="mr-2">
                    {linha.icone}
                  </span>
                )}
                {linha.nome}
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {formatarReais(linha.centavos)}
                {/* A linha zerada (só teve gasto no mês anterior) não é "menos de 1%" do mês */}
                {total > 0 && linha.centavos > 0 && <span className="sr-only">, {parteDoMes(linha.centavos, total)}</span>}
              </span>
            </div>
            <Barra
              centavos={linha.centavos}
              depoisDeHojeCentavos={linha.depoisDeHojeCentavos}
              maior={maior}
              marcaCentavos={linha.comparacao?.antesCentavos}
            />
            {contra && linha.comparacao && (
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                {fraseDaDiferenca(linha.comparacao.agoraCentavos, linha.comparacao.antesCentavos, contra)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
