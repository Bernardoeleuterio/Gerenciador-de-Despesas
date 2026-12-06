import type { Lancamento, NovoLancamento } from "@/lib/dados/repositorio";
import { normalizarTermo } from "@/lib/dados/validacao";
import { somarDias } from "@/lib/lancamento-rapido/datas";
import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";
import { categoriaDaDescricao } from "@/lib/lancamento-rapido/previa";
import { resumir, type Resumo } from "@/lib/resumo";
import type { TransacaoBruta } from "./csv";

/** Distância máxima em dias para considerar um lançamento como possível duplicado. */
export const JANELA_DUPLICADO_DIAS = 2;

const RUÍDO_BANCARIO = new Set([
  "pag",
  "pago",
  "pagamento",
  "compra",
  "debito",
  "credito",
  "cartao",
  "pix",
  "ted",
  "doc",
  "transferencia",
  "enviado",
  "recebido",
  "br",
  "bra",
  "ltda",
  "sa",
  "me",
  "epp",
  "eireli",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "em",
  "no",
  "na",
  "com",
  "para",
  "por",
  "lojas",
  "loja",
]);

/** Diferença absoluta em dias entre duas datas `AAAA-MM-DD`, sem fuso. */
export function diferencaEmDias(a: string, b: string): number {
  const [aa, ma, da] = a.split("-").map(Number);
  const [ab, mb, db] = b.split("-").map(Number);
  const msA = Date.UTC(aa, ma - 1, da);
  const msB = Date.UTC(ab, mb - 1, db);
  return Math.round(Math.abs(msA - msB) / 86_400_000);
}

/** Limpa pontuação bancária ("IFOOD *IFOOD BR" → "ifood ifood br"). */
function textoLimpo(texto: string): string {
  return normalizarTermo(texto)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function palavrasSignificativas(texto: string): string[] {
  return textoLimpo(texto)
    .split(" ")
    .filter((p) => p.length >= 3 && !/^\d+$/.test(p) && !RUÍDO_BANCARIO.has(p));
}

/**
 * Duas descrições parecem ser a mesma compra?
 * Ex.: "IFOOD *IFOOD BR" e "ifood" → sim; "DROGASIL 142" e "drogasil" → sim;
 * "Uber" e "Padaria" → não.
 */
export function descricoesParecidas(a: string, b: string): boolean {
  const limpoA = textoLimpo(a);
  const limpoB = textoLimpo(b);
  if (!limpoA || !limpoB) return false;
  if (limpoA === limpoB) return true;

  const menor = limpoA.length <= limpoB.length ? limpoA : limpoB;
  const maior = limpoA.length <= limpoB.length ? limpoB : limpoA;
  if (menor.length >= 3 && maior.includes(menor)) return true;

  const palavrasA = new Set(palavrasSignificativas(a));
  const palavrasB = new Set(palavrasSignificativas(b));
  if (palavrasA.size === 0 || palavrasB.size === 0) return false;

  let emComum = 0;
  let palavraLongaComum = false;
  for (const p of palavrasA) {
    if (palavrasB.has(p)) {
      emComum++;
      if (p.length >= 4) palavraLongaComum = true;
    } else {
      // Prefixos comuns em faturas truncadas (ex.: "supermerc" vs "supermercado")
      for (const q of palavrasB) {
        const prefixo = p.length <= q.length ? p : q;
        const completa = p.length <= q.length ? q : p;
        if (prefixo.length >= 4 && completa.startsWith(prefixo)) {
          emComum++;
          palavraLongaComum = true;
          break;
        }
      }
    }
  }

  if (emComum === 0) return false;
  if (palavraLongaComum) return true;
  return emComum / Math.min(palavrasA.size, palavrasB.size) >= 0.5;
}

export interface ItemDaPrevia {
  /** Identificador único na prévia. */
  id: string;
  linha: number;
  data: string;
  descricao: string;
  valorCentavos: number;
  tipo: "despesa" | "receita";
  categoriaId: string;
  /** Se bateu com um lançamento já salvo na família (mesmo valor, ±2 dias e descrição parecida). */
  duplicadoDe: Pick<Lancamento, "id" | "data" | "descricao" | "valorCentavos"> | null;
  /** Duplicados já vêm desmarcados por padrão; os demais vêm marcados. */
  selecionado: boolean;
}

/** Janela `AAAA-MM-DD` para buscar os lançamentos existentes que podem ser duplicados. */
export function janelaDeDuplicados(transacoes: readonly TransacaoBruta[]): { inicio: string; fim: string } | null {
  if (transacoes.length === 0) return null;
  let menor = transacoes[0].data;
  let maior = transacoes[0].data;
  for (const t of transacoes) {
    if (t.data < menor) menor = t.data;
    if (t.data > maior) maior = t.data;
  }
  return {
    inicio: somarDias(menor, -JANELA_DUPLICADO_DIAS),
    fim: somarDias(maior, JANELA_DUPLICADO_DIAS),
  };
}

/**
 * Monta a prévia da importação: aplica as regras e palavras-chave da família
 * para sugerir a categoria e marca possíveis duplicados (1-para-1 contra os
 * lançamentos já existentes). Duplicados vêm desmarcados para o usuário decidir.
 */
export function montarPreviaDeImportacao(
  transacoes: readonly TransacaoBruta[],
  existentes: readonly Lancamento[],
  catalogo: Catalogo,
): ItemDaPrevia[] {
  const jaCasados = new Set<string>();

  return transacoes.map((t, indice) => {
    const categoriaId =
      categoriaDaDescricao(t.descricao, t.tipo, t.data, catalogo) ??
      catalogo.categorias.find((c) => c.tipo === t.tipo)?.id ??
      "";

    // Procura o lançamento existente mais próximo em data que bate valor + tipo + descrição parecida
    let melhor: Lancamento | null = null;
    let menorDistancia = JANELA_DUPLICADO_DIAS + 1;
    for (const candidato of existentes) {
      if (jaCasados.has(candidato.id)) continue;
      if (candidato.tipo !== t.tipo || candidato.valorCentavos !== t.valorCentavos) continue;
      const dist = diferencaEmDias(candidato.data, t.data);
      if (dist > JANELA_DUPLICADO_DIAS || dist >= menorDistancia) continue;
      if (!descricoesParecidas(candidato.descricao, t.descricao)) continue;
      melhor = candidato;
      menorDistancia = dist;
    }

    if (melhor) jaCasados.add(melhor.id);

    return {
      id: `imp-${indice}-${t.linha}`,
      linha: t.linha,
      data: t.data,
      descricao: t.descricao,
      valorCentavos: t.valorCentavos,
      tipo: t.tipo,
      categoriaId,
      duplicadoDe: melhor
        ? {
            id: melhor.id,
            data: melhor.data,
            descricao: melhor.descricao,
            valorCentavos: melhor.valorCentavos,
          }
        : null,
      selecionado: melhor === null,
    };
  });
}

/** Totais dos itens marcados para importar, saindo do `resumir()`. */
export function resumirSelecaoDeImportacao(itens: readonly ItemDaPrevia[]): Resumo {
  const selecionados: Lancamento[] = itens
    .filter((item) => item.selecionado)
    .map((item) => ({
      id: item.id,
      tipo: item.tipo,
      valorCentavos: item.valorCentavos,
      data: item.data,
      descricao: item.descricao,
      categoriaId: item.categoriaId,
      contaId: null,
      pagoPor: null,
      status: "pago",
      parcela: null,
      tags: [],
    }));
  return resumir(selecionados);
}

/** Converte os itens marcados para `NovoLancamento[]` prontos para o `Repositorio`. */
export function novosLancamentosDaImportacao(
  itens: readonly ItemDaPrevia[],
  opcoes: { contaId: string | null; contaEhCartao: boolean; pagoPor: string | null },
): NovoLancamento[] {
  return itens
    .filter((item) => item.selecionado && item.categoriaId !== "")
    .map((item) => ({
      tipo: item.tipo,
      valorCentavos: item.valorCentavos,
      data: item.data,
      descricao: item.descricao,
      categoriaId: item.categoriaId,
      // Receita nunca entra em conta do tipo cartão
      contaId: item.tipo === "receita" && opcoes.contaEhCartao ? null : opcoes.contaId,
      pagoPor: opcoes.pagoPor,
      status: "pago",
      tags: [],
    }));
}
