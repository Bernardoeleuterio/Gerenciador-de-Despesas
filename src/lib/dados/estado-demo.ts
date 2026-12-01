import type { Categoria, Conta, Convite, Familia, Lancamento, Membro, Regra } from "./repositorio";

// O formato em que a demo guarda tudo no localStorage. Mudou o formato de um
// jeito que o antigo não serve mais? Sobe a versão, e quem tinha o antigo
// começa de novo.
//
// 2: as categorias de receita (Etapa 9). O que estava guardado não tem onde
// pôr uma receita, e a família de exemplo ganhou o salário.
export const VERSAO_DEMO = 2;

export interface LancamentoGuardado extends Lancamento {
  /** Ordem de criação: desempata lançamentos do mesmo dia. */
  sequencia: number;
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
}
