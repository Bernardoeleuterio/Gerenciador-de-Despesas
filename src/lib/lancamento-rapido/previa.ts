import { CATEGORIA_QUANDO_NADA_CASA } from "@/lib/dados/categorias-padrao";
import type { NovoLancamento, TipoLancamento } from "@/lib/dados/repositorio";
import { normalizarTermo } from "@/lib/dados/validacao";
import { interpretar, type Catalogo, type Interpretacao, type ValorPossivel } from "./interpretar";

/** O que a pessoa escolheu tocando nos chips: vale mais que o texto. */
export interface Escolhas {
  /** O chip de tipo: gasto ou receita, valha o que valer o "+" do texto. */
  tipo?: TipoLancamento;
  valorCentavos?: number;
  categoriaId?: string;
  data?: string;
  /** Nulo de propósito: "sem conta". */
  contaId?: string | null;
  /** Nulo de propósito: "ninguém em especial". */
  pagoPor?: string | null;
  /** O chip de parcelas: em quantas vezes (1 é à vista), valha o que valer o "10x" do texto. */
  parcelas?: number;
}

/** O que vale quando nem o texto nem os chips dizem. */
export interface Padroes {
  /** Quem está lançando: é quem pagou, se nada disser outra coisa. */
  euId: string;
  /** A última conta usada neste aparelho. Numa receita, só se não for cartão. */
  contaPadraoId: string | null;
}

/** Por que ainda não dá para salvar. */
export type Bloqueio =
  | "vazio"
  | "sem-valor"
  | "valor-ambiguo"
  | "receita-parcelada"
  | "parcela-sem-valor"
  | "sem-categoria";

export interface Previa {
  interpretacao: Interpretacao;
  tipo: TipoLancamento;
  valorCentavos: number | null;
  valoresPossiveis: ValorPossivel[];
  descricao: string;
  data: string;
  categoriaId: string | null;
  /** De onde veio a categoria; nulo quando é o "Outros" (ou "Outras receitas") de quando nada casou. */
  categoriaPor: "regra" | "palavra-chave" | "escolha" | null;
  contaId: string | null;
  /** Quando o texto disse "cartão" e a família tem mais de um. */
  contasPossiveis: string[];
  /** Quem pagou o gasto, ou quem recebeu a receita. */
  pagoPor: string | null;
  /** Em quantas vezes: 1 é à vista. Parcelado, o valor do `novo` é o total da compra. */
  parcelas: number;
  /** As tags do texto ("#viagem-praia"), sem o "#". Numa compra parcelada, vão em todas as parcelas. */
  tags: string[];
  bloqueio: Bloqueio | null;
  /** Pronto para salvar — só quando não há bloqueio. */
  novo: NovoLancamento | null;
}

const LIMITE_DA_DESCRICAO = 120;

/**
 * Junta o que o texto diz (o parser), o que a pessoa escolheu nos chips e os
 * padrões (quem lança pagou; a última conta usada) na prévia que a tela
 * mostra — e no lançamento pronto para salvar. Função pura.
 */
export function montarPrevia(
  texto: string,
  hoje: string,
  catalogo: Catalogo,
  padroes: Padroes,
  escolhas: Escolhas = {},
): Previa {
  const lido = interpretar(texto, hoje, catalogo, escolhas.tipo);
  const { tipo } = lido;

  const valorCentavos = escolhas.valorCentavos ?? lido.valorCentavos;
  // Escolheu um dos candidatos ("2 pizzas 80" → 80): a descrição é a dele
  const candidato = lido.valoresPossiveis.find((v) => v.valorCentavos === escolhas.valorCentavos);
  const descricao = candidato?.descricao ?? lido.descricao;

  // A categoria escolhida no chip só vale se for do tipo: trocar de gasto para
  // receita deixa para trás o "Mercado" que tinha sido escolhido
  const doTipo = (id: string | undefined) => catalogo.categorias.some((c) => c.id === id && c.tipo === tipo);
  const escolhida = doTipo(escolhas.categoriaId) ? escolhas.categoriaId! : null;
  const seNadaCasar = catalogo.categorias.find((c) => c.tipo === tipo && c.nome === CATEGORIA_QUANDO_NADA_CASA[tipo]);
  const categoriaId = escolhida ?? lido.categoriaId ?? seNadaCasar?.id ?? null;
  const categoriaPor = escolhida ? "escolha" : lido.categoriaPor;

  // Receita não entra no cartão de crédito: se a conta de sempre é um cartão,
  // a receita fica sem conta até alguém dizer qual
  const padraoEhCartao = catalogo.contas.some((c) => c.id === padroes.contaPadraoId && c.tipo === "cartao");
  const contaPadraoId = tipo === "receita" && padraoEhCartao ? null : padroes.contaPadraoId;
  const contaEscolhida = escolhas.contaId !== undefined;
  const contaId = contaEscolhida
    ? escolhas.contaId!
    : (lido.contaId ?? (lido.contasPossiveis.length > 0 ? null : contaPadraoId));
  const contasPossiveis = contaEscolhida ? [] : lido.contasPossiveis;
  const pagoPor = escolhas.pagoPor !== undefined ? escolhas.pagoPor : padroes.euId;
  const data = escolhas.data ?? lido.data;
  const parcelas = escolhas.parcelas ?? lido.parcelas;

  const bloqueio: Bloqueio | null =
    texto.trim() === ""
      ? "vazio"
      : valorCentavos === null
        ? lido.valoresPossiveis.length > 1
          ? "valor-ambiguo"
          : "sem-valor"
        : parcelas > 1 && tipo === "receita"
          ? "receita-parcelada"
          : // "0,05 chiclete 10x": cada parcela precisa de pelo menos um centavo
            parcelas > valorCentavos
            ? "parcela-sem-valor"
            : categoriaId === null
              ? "sem-categoria"
              : null;

  const nomeDaCategoria = catalogo.categorias.find((c) => c.id === categoriaId)?.nome ?? "";
  const novo: NovoLancamento | null =
    bloqueio === null
      ? {
          tipo,
          valorCentavos: valorCentavos!,
          data,
          // Sem descrição ("50 pix"), vale o nome da categoria
          descricao: (descricao || nomeDaCategoria).slice(0, LIMITE_DA_DESCRICAO),
          categoriaId: categoriaId!,
          contaId,
          pagoPor,
          tags: lido.tags,
        }
      : null;

  return {
    interpretacao: lido,
    tipo,
    valorCentavos,
    valoresPossiveis: lido.valoresPossiveis,
    descricao,
    data,
    categoriaId,
    categoriaPor,
    contaId,
    contasPossiveis,
    pagoPor,
    parcelas,
    tags: lido.tags,
    bloqueio,
    novo,
  };
}

/**
 * A categoria que a descrição indica no tipo — ou a de quando nada casa. É o
 * que a tela põe quando a pessoa troca gasto por receita (ou o contrário).
 */
export function categoriaDaDescricao(
  descricao: string,
  tipo: TipoLancamento,
  hoje: string,
  catalogo: Catalogo,
): string | null {
  const pelaDescricao = interpretar(descricao, hoje, catalogo, tipo).categoriaId;
  const doTipo = catalogo.categorias.filter((categoria) => categoria.tipo === tipo);
  return (
    pelaDescricao ??
    doTipo.find((categoria) => categoria.nome === CATEGORIA_QUANDO_NADA_CASA[tipo])?.id ??
    doTipo[0]?.id ??
    null
  );
}

/**
 * O termo da regra que a tela oferece quando a pessoa troca a categoria:
 * a descrição, normalizada. Nulo quando não há o que ensinar.
 */
export function termoParaRegra(previa: Previa): string | null {
  const termo = normalizarTermo(previa.descricao);
  return termo.length > 0 && termo.length <= 60 ? termo : null;
}
