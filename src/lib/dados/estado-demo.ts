import type {
  Categoria,
  Conta,
  Convite,
  Familia,
  Lancamento,
  Membro,
  Meta,
  MovimentoDaMeta,
  Orcamento,
  Recorrencia,
  Regra,
} from "./repositorio";

// O formato em que a demo guarda tudo no localStorage. Mudou o formato de um
// jeito que o antigo não serve mais? Sobe a versão, e quem tinha o antigo
// começa de novo.
//
// 2: as categorias de receita (Etapa 9). O que estava guardado não tem onde
// pôr uma receita, e a família de exemplo ganhou o salário.
// 3: as contas fixas (Etapa 10). A família de exemplo ganhou as dela, com os
// previstos do mês.
// 4: as parcelas (Etapa 11). Todo lançamento guardado diz se é parcela, e a
// família de exemplo ganhou compras parceladas no cartão.
// 5: o orçamento e as metas (Etapa 12). A família de exemplo ganhou os
// limites das categorias e duas metas, com o que já guardou nelas.
// 6: as tags (Etapa 16). Todo lançamento guardado tem as tags dele, e a
// família de exemplo ganhou a viagem de férias, marcada com #viagem-praia.
export const VERSAO_DEMO = 6;

export interface LancamentoGuardado extends Lancamento {
  /** Ordem de criação: desempata lançamentos do mesmo dia. */
  sequencia: number;
  /** A conta fixa de onde veio (o papel de lancamentos.recorrencia_id); a tela não vê. */
  recorrenciaId?: string | null;
}

export interface RecorrenciaGuardada extends Recorrencia {
  /** O primeiro dia (`AAAA-MM-01`) do último mês em que o previsto já foi gerado. */
  geradaAte: string | null;
}

export interface EstadoDemo {
  versao: typeof VERSAO_DEMO;
  familia: Familia;
  euId: string;
  membros: Membro[];
  categorias: Categoria[];
  contas: Conta[];
  lancamentos: LancamentoGuardado[];
  proximaSequencia: number;
  convites: Convite[];
  regras: Regra[];
  recorrencias: RecorrenciaGuardada[];
  orcamentos: Orcamento[];
  metas: Meta[];
  /** Na ordem em que foram feitos: no mesmo dia, o último é o mais recente. */
  movimentosDasMetas: MovimentoDaMeta[];
}
