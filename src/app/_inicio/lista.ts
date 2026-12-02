import type { AlteracaoLancamento, Lancamento } from "@/lib/dados";
import { mesDe } from "@/lib/meses";

/**
 * Põe o lançamento, novo ou alterado, na lista do mês que está na tela: do dia
 * mais recente para o mais antigo; no mesmo dia, o novo fica em cima e o
 * alterado fica onde estava. Se ele agora é de outro mês, sai da lista.
 */
export function colocarNaLista(lista: readonly Lancamento[], lancamento: Lancamento, mes: string): Lancamento[] {
  const semEle = lista.filter((item) => item.id !== lancamento.id);
  if (mesDe(lancamento.data) !== mes) return semEle;
  const estava = semEle.length < lista.length;
  const nova = estava
    ? lista.map((item) => (item.id === lancamento.id ? lancamento : item))
    : [lancamento, ...lista];
  // O sort é estável: no mesmo dia, a ordem de antes se mantém
  return nova.sort((a, b) => b.data.localeCompare(a.data));
}

/** O que dá para mudar na tela de edição (e na de pagar uma conta fixa). */
export type Editavel = Pick<
  Lancamento,
  "tipo" | "valorCentavos" | "descricao" | "categoriaId" | "data" | "contaId" | "pagoPor" | "status" | "tags"
>;

// O tipo e a categoria vão juntos: trocar de gasto para receita troca a
// categoria também. E o status, para o "Desfazer" de quem marcou como paga.
const CAMPOS = ["tipo", "valorCentavos", "descricao", "categoriaId", "data", "contaId", "pagoPor", "status"] as const;

/** Só o que mudou: é o que vai para o banco. As tags mudam juntas, como uma lista. */
export function oQueMudou(original: Lancamento, editado: Editavel): AlteracaoLancamento {
  const mudancas: AlteracaoLancamento = {};
  for (const campo of CAMPOS) {
    if (editado[campo] !== original[campo]) Object.assign(mudancas, { [campo]: editado[campo] });
  }
  if (editado.tags.join(" ") !== original.tags.join(" ")) mudancas.tags = [...editado.tags];
  return mudancas;
}

/** Para desfazer uma alteração: os campos que mudaram, com o valor de antes. */
export function comoEra(original: Lancamento, mudancas: AlteracaoLancamento): AlteracaoLancamento {
  const antes: AlteracaoLancamento = {};
  for (const campo of CAMPOS) {
    if (campo in mudancas) Object.assign(antes, { [campo]: original[campo] });
  }
  if ("tags" in mudancas) antes.tags = [...original.tags];
  return antes;
}
