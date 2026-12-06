import { z } from "zod";
import type { TipoLancamento } from "@/lib/dados/repositorio";
import { normalizarTermo } from "@/lib/dados/validacao";
import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";
import type { Previa } from "@/lib/lancamento-rapido/previa";
import { FORMA_DA_TAG, MAXIMO_DE_TAGS, TAMANHO_DA_TAG, normalizarTag } from "@/lib/tags";

// Mesmo cuidado do validacao.ts: evita `new Function` do Zod sob CSP estrita.
z.config({ jitless: true });

/** Limites de segurança para áudio vindo do Telegram: até 60 s e 2 MB. */
export const MAXIMO_AUDIO_SEGUNDOS = 60;
export const MAXIMO_AUDIO_BYTES = 2 * 1024 * 1024;

export interface AudioParaTranscrever {
  dados: Uint8Array;
  mimeType: string;
}

/** O que o LLM devolve depois de validado contra o catálogo real da família. */
export interface LancamentoDoLlm {
  tipo: TipoLancamento;
  valorCentavos: number;
  descricao: string;
  data: string;
  categoriaId: string;
  contaId: string | null;
  parcelas: number;
  tags: string[];
}

export type ResultadoDoLlm =
  | { status: "lancamento"; lancamento: LancamentoDoLlm }
  | { status: "nao_entendi"; motivo?: string };

/**
 * Interface do fallback de texto livre e transcrição de áudio.
 * Na família, fala com o Gemini; na demo, usa respostas gravadas (sem rede nem chave).
 */
export interface InterpretadorLlm {
  interpretarTexto(texto: string, hoje: string, catalogo: Catalogo): Promise<ResultadoDoLlm>;
  transcreverAudio?(audio: AudioParaTranscrever): Promise<string | null>;
}

const esquemaTagsDoLlm = z
  .array(z.string())
  .optional()
  .default([])
  .transform((tags) => [...new Set(tags.map(normalizarTag).filter(Boolean))])
  .pipe(z.array(z.string().min(1).max(TAMANHO_DA_TAG).regex(FORMA_DA_TAG)).max(MAXIMO_DE_TAGS));

/**
 * O contrato do tool calling `registrar_lancamento`, antes de conferir contra o
 * catálogo da família. Reais viram centavos inteiros aqui ou já chegam em centavos.
 */
const esquemaSaidaBruta = z.strictObject({
  tipo: z.enum(["despesa", "receita"]),
  valorCentavos: z.number().int().min(1).max(1_000_000_000),
  descricao: z.string().trim().min(1).max(120),
  data: z.iso.date(),
  categoria: z.string().trim().min(1).max(80),
  conta: z.string().trim().min(1).max(80).nullable().optional(),
  parcelas: z.number().int().min(1).max(48).optional().default(1),
  tags: esquemaTagsDoLlm,
});

export type SaidaBrutaDoLlm = z.input<typeof esquemaSaidaBruta>;

/**
 * Valida a saída crua do tool calling com Zod e amarra a categoria e a conta à
 * lista fechada da família. Categoria inventada, categoria do tipo errado ou
 * receita parcelada são recusadas — nada suspeito passa para a prévia.
 */
export function validarSaidaDoLlm(bruto: unknown, catalogo: Catalogo): ResultadoDoLlm {
  const resultado = esquemaSaidaBruta.safeParse(bruto);
  if (!resultado.success) return { status: "nao_entendi" };
  const dados = resultado.data;

  // Receita não entra parcelada, e cada parcela precisa de pelo menos 1 centavo
  if (dados.tipo === "receita" && dados.parcelas > 1) return { status: "nao_entendi" };
  if (dados.parcelas > dados.valorCentavos) return { status: "nao_entendi" };

  // Categoria fechada: precisa existir no catálogo e ser do mesmo tipo do lançamento
  const alvoCategoria = normalizarTermo(dados.categoria);
  const categoria = catalogo.categorias.find(
    (c) => c.tipo === dados.tipo && normalizarTermo(c.nome) === alvoCategoria,
  );
  if (!categoria) return { status: "nao_entendi" };

  // Conta opcional: só aceita se existir no catálogo; receita nunca entra em cartão
  let contaId: string | null = null;
  if (dados.conta) {
    const alvoConta = normalizarTermo(dados.conta);
    const conta = catalogo.contas.find((c) => normalizarTermo(c.nome) === alvoConta);
    if (conta && !(dados.tipo === "receita" && conta.tipo === "cartao")) {
      contaId = conta.id;
    }
  }

  return {
    status: "lancamento",
    lancamento: {
      tipo: dados.tipo,
      valorCentavos: dados.valorCentavos,
      descricao: dados.descricao,
      data: dados.data,
      categoriaId: categoria.id,
      contaId,
      parcelas: dados.parcelas,
      tags: dados.tags,
    },
  };
}

/**
 * Converte um lançamento já validado do LLM numa `Previa` do app, para passar
 * exatamente pelo mesmo fluxo de prévia e confirmação (✅ / ✏️) do bot.
 */
export function previaDoLlm(lancamento: LancamentoDoLlm, membroId: string): Previa {
  return {
    interpretacao: {
      tipo: lancamento.tipo,
      valorCentavos: lancamento.valorCentavos,
      valoresPossiveis: [],
      descricao: lancamento.descricao,
      data: lancamento.data,
      categoriaId: lancamento.categoriaId,
      categoriaPor: null,
      contaId: lancamento.contaId,
      contasPossiveis: [],
      parcelas: lancamento.parcelas,
      tags: lancamento.tags,
    },
    tipo: lancamento.tipo,
    valorCentavos: lancamento.valorCentavos,
    valoresPossiveis: [],
    descricao: lancamento.descricao,
    data: lancamento.data,
    categoriaId: lancamento.categoriaId,
    categoriaPor: null,
    contaId: lancamento.contaId,
    contasPossiveis: [],
    pagoPor: membroId,
    parcelas: lancamento.parcelas,
    tags: lancamento.tags,
    bloqueio: null,
    novo: {
      tipo: lancamento.tipo,
      valorCentavos: lancamento.valorCentavos,
      data: lancamento.data,
      descricao: lancamento.descricao,
      categoriaId: lancamento.categoriaId,
      contaId: lancamento.contaId,
      pagoPor: membroId,
      tags: lancamento.tags,
    },
  };
}
