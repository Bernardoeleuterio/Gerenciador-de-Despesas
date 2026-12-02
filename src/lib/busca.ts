import type { Lancamento } from "@/lib/dados/repositorio";
import { normalizar } from "@/lib/lancamento-rapido/texto";
import { diasNoMes, mesAnterior, mesDe } from "@/lib/meses";
import { tagDoTexto } from "@/lib/tags";

// A busca: uma função pura sobre os lançamentos da família, que a tela busca
// uma vez só. Com o tamanho de uma família, filtrar na hora, no navegador, é
// instantâneo — e é a mesma coisa nos dois modos.

/** O que a pessoa escreveu no campo da busca, já separado. */
export interface Consulta {
  /** As palavras, minúsculas e sem acento: todas têm de aparecer. */
  palavras: string[];
  /** As tags ("#viagem-praia"), sem o "#": o lançamento tem de ter todas. */
  tags: string[];
}

/** "Pousada #Viagem-Praia" → palavras ["pousada"], tags ["viagem-praia"]. */
export function entenderConsulta(texto: string): Consulta {
  const palavras: string[] = [];
  const tags: string[] = [];
  for (const parte of texto.split(/\s+/).filter(Boolean)) {
    if (parte.startsWith("#")) {
      const tag = tagDoTexto(parte);
      if (tag && !tags.includes(tag)) tags.push(tag);
    } else {
      palavras.push(normalizar(parte));
    }
  }
  return { palavras, tags };
}

export interface Filtros {
  /** O campo da busca: palavras da descrição (ou de uma tag) e #tags. */
  texto: string;
  categoriaId?: string;
  /** Quem pagou: um membro; nulo é "ninguém em especial". Sem ele, qualquer um. */
  pagoPor?: string | null;
  /** A conta ou o cartão; nulo é "sem conta". Sem ele, qualquer uma. */
  contaId?: string | null;
  /** O período, `AAAA-MM-DD`, os dois inclusive. Sem eles, sem limite. */
  de?: string;
  ate?: string;
}

/** Se a busca pede alguma coisa: sem texto e sem filtro, não há o que mostrar. */
export function temCriterio(filtros: Filtros): boolean {
  const { palavras, tags } = entenderConsulta(filtros.texto);
  return (
    palavras.length > 0 ||
    tags.length > 0 ||
    filtros.categoriaId !== undefined ||
    filtros.pagoPor !== undefined ||
    filtros.contaId !== undefined ||
    filtros.de !== undefined ||
    filtros.ate !== undefined
  );
}

/**
 * Os lançamentos que passam em tudo: cada palavra aparece na descrição (ou
 * numa tag) — sem diferença de acento nem de maiúscula —, cada #tag está no
 * lançamento, e os filtros batem. Na ordem em que vieram (o repositório manda
 * do mais recente para o mais antigo).
 */
export function buscar(lancamentos: readonly Lancamento[], filtros: Filtros): Lancamento[] {
  const { palavras, tags } = entenderConsulta(filtros.texto);
  return lancamentos.filter((lancamento) => {
    if (filtros.categoriaId !== undefined && lancamento.categoriaId !== filtros.categoriaId) return false;
    if (filtros.pagoPor !== undefined && lancamento.pagoPor !== filtros.pagoPor) return false;
    if (filtros.contaId !== undefined && lancamento.contaId !== filtros.contaId) return false;
    if (filtros.de !== undefined && lancamento.data < filtros.de) return false;
    if (filtros.ate !== undefined && lancamento.data > filtros.ate) return false;
    if (!tags.every((tag) => lancamento.tags.includes(tag))) return false;
    const descricao = normalizar(lancamento.descricao);
    return palavras.every(
      (palavra) => descricao.includes(palavra) || lancamento.tags.some((tag) => tag.includes(palavra)),
    );
  });
}

export interface TagEmUso {
  tag: string;
  /** Em quantos lançamentos ela está. */
  quantos: number;
}

/** As tags da família, da mais usada para a menos usada (e, no empate, em ordem alfabética). */
export function tagsEmUso(lancamentos: readonly Lancamento[]): TagEmUso[] {
  const contagem = new Map<string, number>();
  for (const lancamento of lancamentos) {
    for (const tag of lancamento.tags) contagem.set(tag, (contagem.get(tag) ?? 0) + 1);
  }
  return [...contagem]
    .map(([tag, quantos]) => ({ tag, quantos }))
    .sort((a, b) => b.quantos - a.quantos || a.tag.localeCompare(b.tag));
}

/** Os atalhos de período da busca. */
export type AtalhoDePeriodo = "tudo" | "este-mes" | "mes-passado" | "ultimos-3-meses" | "este-ano";

export const ATALHOS_DE_PERIODO: Record<AtalhoDePeriodo, string> = {
  tudo: "Tudo",
  "este-mes": "Este mês",
  "mes-passado": "Mês passado",
  "ultimos-3-meses": "Últimos 3 meses",
  "este-ano": "Este ano",
};

function ultimoDia(mes: string): string {
  return `${mes}-${String(diasNoMes(mes)).padStart(2, "0")}`;
}

/**
 * O período de um atalho, contado a partir de `hoje`. Os meses vão inteiros:
 * o mês de hoje entra até o fim, com as parcelas que já têm data nele. "Os
 * últimos 3 meses" são o de hoje e os dois anteriores.
 */
export function periodoDoAtalho(atalho: AtalhoDePeriodo, hoje: string): { de?: string; ate?: string } {
  const mes = mesDe(hoje);
  switch (atalho) {
    case "tudo":
      return {};
    case "este-mes":
      return { de: `${mes}-01`, ate: ultimoDia(mes) };
    case "mes-passado":
      return { de: `${mesAnterior(mes)}-01`, ate: ultimoDia(mesAnterior(mes)) };
    case "ultimos-3-meses":
      return { de: `${mesAnterior(mesAnterior(mes))}-01`, ate: ultimoDia(mes) };
    case "este-ano":
      return { de: `${hoje.slice(0, 4)}-01-01`, ate: `${hoje.slice(0, 4)}-12-31` };
  }
}
