import type { ReactNode } from "react";
import { IconeDaSituacao } from "@/componentes/icone-da-situacao";
import { formatarReais } from "@/lib/formato";
import { porcentagemDoLimite, type Ritmo, type Situacao } from "@/lib/orcamento";

// O que a tela inicial e a tela do orçamento mostram igual: a barra do limite
// e as frases da situação e do ritmo.

/** A cor de cada situação: verde, âmbar e vermelho ficam só para o orçamento. Sempre com texto e ícone junto. */
const PREENCHIDO: Record<Situacao, string> = {
  ok: "bg-emerald-600 dark:bg-emerald-500",
  perto: "bg-amber-500 dark:bg-amber-400",
  passou: "bg-red-600 dark:bg-red-500",
};

export const TEXTO_DA_SITUACAO: Record<Situacao, string> = {
  ok: "text-zinc-600 dark:text-zinc-400",
  perto: "text-amber-800 dark:text-amber-300",
  passou: "text-red-700 dark:text-red-400",
};

/**
 * A barra do limite: o trilho é o limite inteiro; o preenchido, o que já foi
 * gasto, na cor da situação; o listrado, o que ainda está a pagar (contas
 * fixas previstas). A marca fina é onde o gasto estaria hoje no ritmo do mês.
 * A barra só ilustra: os números estão escritos. (Só `span`: ela também vai
 * dentro de botão.)
 */
export function BarraDoLimite(props: {
  gastoCentavos: number;
  limiteCentavos: number;
  situacao: Situacao;
  previstoCentavos?: number;
  /** De 0 a 1: onde o gasto estaria hoje, no ritmo do mês (a parte do limite). Só no mês de hoje. */
  ritmo?: number;
}) {
  const { gastoCentavos, limiteCentavos, situacao, previstoCentavos = 0, ritmo } = props;
  const gasto = Math.min(gastoCentavos / limiteCentavos, 1);
  const previsto = Math.min(previstoCentavos / limiteCentavos, 1 - gasto);

  return (
    <span aria-hidden className="relative block h-2 rounded-full bg-zinc-200 dark:bg-zinc-800">
      <span className="flex h-full gap-0.5 overflow-hidden rounded-full">
        {gasto > 0 && (
          <span className={`h-full shrink-0 rounded-r-full ${PREENCHIDO[situacao]}`} style={{ width: `max(4px, ${gasto * 100}%)` }} />
        )}
        {previsto > 0 && (
          <span
            className="h-full shrink-0 rounded-r-full bg-[repeating-linear-gradient(135deg,var(--color-zinc-400)_0_2px,transparent_2px_5px)] dark:bg-[repeating-linear-gradient(135deg,var(--color-zinc-500)_0_2px,transparent_2px_5px)]"
            style={{ width: `${previsto * 100}%` }}
          />
        )}
      </span>
      {ritmo !== undefined && (
        <span
          className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-zinc-900 dark:bg-zinc-100"
          style={{ left: `calc(${Math.min(ritmo, 1) * 100}% - 1px)` }}
        />
      )}
    </span>
  );
}

/** Como está a categoria contra o limite, em palavras: "92% do limite, faltam R$ 120,00". */
export function fraseDaSituacao(gastoCentavos: number, limiteCentavos: number, situacao: Situacao): string {
  const falta = formatarReais(limiteCentavos - gastoCentavos);
  if (situacao === "ok") return `Faltam ${falta}`;
  if (situacao === "perto") return `${porcentagemDoLimite(gastoCentavos, limiteCentavos)}% do limite, faltam ${falta}`;
  if (gastoCentavos === limiteCentavos) return "Chegou ao limite";
  return `Passou ${formatarReais(gastoCentavos - limiteCentavos)} do limite`;
}

/** O aviso de quando acontece, com o nome da categoria: "Mercado chegou a 85% do limite.". */
export function fraseDoAlerta(nome: string, gastoCentavos: number, limiteCentavos: number, situacao: "perto" | "passou"): string {
  if (situacao === "perto") return `${nome} chegou a ${porcentagemDoLimite(gastoCentavos, limiteCentavos)}% do limite.`;
  if (gastoCentavos === limiteCentavos) return `${nome} chegou ao limite do mês.`;
  return `${nome} passou do limite em ${formatarReais(gastoCentavos - limiteCentavos)}.`;
}

/**
 * O veredito primeiro, a conta depois: "O gasto está R$ 600,00 abaixo do
 * ritmo: até o dia 16 de 31, o esperado era R$ 1.600,00." — e, quando já
 * venceu alguma conta fixa, que ela está na conta.
 */
export function fraseDoRitmo(ritmo: Ritmo): string {
  const fixas = ritmo.fixasVencidasCentavos > 0 ? ", com as contas fixas que já venceram" : "";
  const conta = `até o dia ${ritmo.dia} de ${ritmo.dias}, o esperado era ${formatarReais(ritmo.esperadoCentavos)}${fixas}.`;
  if (ritmo.diferencaCentavos === 0) return `O gasto está bem no ritmo: ${conta}`;
  const quanto = formatarReais(Math.abs(ritmo.diferencaCentavos));
  return `O gasto está ${quanto} ${ritmo.diferencaCentavos < 0 ? "abaixo" : "acima"} do ritmo: ${conta}`;
}

/** A linha da situação de uma categoria, com o ícone e a cor dela. (Um `span`: vai também dentro de botão.) */
export function LinhaDaSituacao(props: { situacao: Situacao; children: ReactNode }) {
  const { situacao, children } = props;
  return (
    <span className={`flex min-w-0 items-start gap-1.5 text-sm ${TEXTO_DA_SITUACAO[situacao]}`}>
      {situacao !== "ok" && <IconeDaSituacao situacao={situacao} className="mt-0.5 size-4 shrink-0" />}
      <span>{children}</span>
    </span>
  );
}
