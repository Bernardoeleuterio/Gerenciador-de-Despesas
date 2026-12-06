import { normalizarTermo } from "@/lib/dados/validacao";
import { somarDias } from "@/lib/lancamento-rapido/datas";
import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";
import { validarSaidaDoLlm, type InterpretadorLlm, type ResultadoDoLlm, type SaidaBrutaDoLlm } from "./esquema";

export const AVISO_LLM_DEMO =
  "Na demonstração, o LLM fica desligado (sem chave nem custo). Teste uma das frases de exemplo ou mande no formato rápido, como 50 ifood.";

export interface ExemploGravado {
  frase: string;
  /** Quantos dias somar a `hoje` (0 = hoje, -1 = ontem, -2 = anteontem). */
  deslocamentoDias: number;
  saida: Omit<SaidaBrutaDoLlm, "data">;
}

/**
 * Frases soltas de exemplo para a demo: mostram como o fallback de LLM funciona
 * passando pelo mesmo validador Zod e pela mesma confirmação ✅ / ✏️, sem chave
 * nem chamada externa.
 */
export const EXEMPLOS_TEXTO_LIVRE_DEMO: readonly ExemploGravado[] = [
  {
    frase: "paguei 89 e 90 de luz ontem no pix",
    deslocamentoDias: -1,
    saida: {
      tipo: "despesa",
      valorCentavos: 8_990,
      descricao: "luz",
      categoria: "Contas da casa",
      conta: "Pix / débito",
      parcelas: 1,
      tags: [],
    },
  },
  {
    frase: "gastei oitenta reais no mercado hoje",
    deslocamentoDias: 0,
    saida: {
      tipo: "despesa",
      valorCentavos: 8_000,
      descricao: "mercado",
      categoria: "Mercado",
      conta: null,
      parcelas: 1,
      tags: [],
    },
  },
  {
    frase: "comprei remédio na farmácia por trinta e dois e noventa",
    deslocamentoDias: 0,
    saida: {
      tipo: "despesa",
      valorCentavos: 3_290,
      descricao: "farmácia",
      categoria: "Saúde",
      conta: null,
      parcelas: 1,
      tags: [],
    },
  },
  {
    frase: "parcelei uma geladeira de seiscentos reais em dez vezes no cartão",
    deslocamentoDias: 0,
    saida: {
      tipo: "despesa",
      valorCentavos: 60_000,
      descricao: "geladeira",
      categoria: "Moradia",
      conta: "Cartão de crédito",
      parcelas: 10,
      tags: [],
    },
  },
  {
    frase: "recebi três mil e quinhentos de salário hoje no pix",
    deslocamentoDias: 0,
    saida: {
      tipo: "receita",
      valorCentavos: 350_000,
      descricao: "salário",
      categoria: "Salário",
      conta: "Pix / débito",
      parcelas: 1,
      tags: [],
    },
  },
];

export interface AudioSimuladoDemo {
  /** Rótulo curto para o botão no simulador da demo. */
  rotulo: string;
  duracaoSegundos: number;
  /** O que a transcrição "ouviu". */
  transcricao: string;
}

/** Exemplos de áudio simulado para a demo (sem upload nem chamada externa). */
export const EXEMPLOS_AUDIO_DEMO: readonly AudioSimuladoDemo[] = [
  {
    rotulo: "🎤 Áudio: luz ontem no pix",
    duracaoSegundos: 4,
    transcricao: "paguei 89 e 90 de luz ontem no pix",
  },
  {
    rotulo: "🎤 Áudio: farmácia",
    duracaoSegundos: 3,
    transcricao: "comprei remédio na farmácia por trinta e dois e noventa",
  },
];

/**
 * Interpretador da demo: responde só às frases gravadas de exemplo, passando
 * pelo mesmo validador Zod do LLM real. Sem rede, sem chave e sem abuso.
 */
export function criarInterpretadorDemo(): InterpretadorLlm {
  const porFrase = new Map(EXEMPLOS_TEXTO_LIVRE_DEMO.map((item) => [normalizarTermo(item.frase), item]));

  return {
    async interpretarTexto(texto: string, hoje: string, catalogo: Catalogo): Promise<ResultadoDoLlm> {
      const achado = porFrase.get(normalizarTermo(texto));
      if (!achado) return { status: "nao_entendi", motivo: AVISO_LLM_DEMO };

      return validarSaidaDoLlm(
        {
          ...achado.saida,
          data: somarDias(hoje, achado.deslocamentoDias),
        },
        catalogo,
      );
    },
  };
}
