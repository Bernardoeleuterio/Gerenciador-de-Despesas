import type { Armazenamento } from "@/lib/dados/demo";
import { normalizarTermo } from "@/lib/dados/validacao";
import type { MapeamentoCsv } from "./csv";

export const CHAVE_MAPEAMENTOS = "gerenciador-de-despesas:mapeamentos-importacao";

export interface MapeamentoSalvo {
  /** Nome amigável do banco/fatura (ex.: "Nubank fatura", "Inter extrato"). */
  banco: string;
  mapeamento: MapeamentoCsv;
}

function valido(item: unknown): item is MapeamentoSalvo {
  if (typeof item !== "object" || item === null) return false;
  const { banco, mapeamento } = item as Partial<MapeamentoSalvo>;
  if (typeof banco !== "string" || !banco.trim()) return false;
  if (typeof mapeamento !== "object" || mapeamento === null) return false;
  const m = mapeamento as Partial<MapeamentoCsv>;
  return (
    Number.isInteger(m.data) &&
    m.data! >= 0 &&
    Number.isInteger(m.descricao) &&
    m.descricao! >= 0 &&
    Number.isInteger(m.valor) &&
    m.valor! >= 0 &&
    (m.sinal === "extrato" || m.sinal === "fatura")
  );
}

/** Lista os mapeamentos de colunas salvos por banco no aparelho, em ordem alfabética. */
export function listarMapeamentosSalvos(armazenamento: Armazenamento | null): MapeamentoSalvo[] {
  if (!armazenamento) return [];
  try {
    const bruto = armazenamento.getItem(CHAVE_MAPEAMENTOS);
    if (!bruto) return [];
    const lido: unknown = JSON.parse(bruto);
    if (!Array.isArray(lido)) return [];
    return lido.filter(valido).sort((a, b) => a.banco.localeCompare(b.banco, "pt-BR"));
  } catch {
    return [];
  }
}

/** Salva (ou atualiza) o mapeamento de colunas de um banco no aparelho. */
export function salvarMapeamentoDoBanco(
  armazenamento: Armazenamento | null,
  banco: string,
  mapeamento: MapeamentoCsv,
): MapeamentoSalvo[] {
  const nome = banco.trim().slice(0, 50);
  if (!nome) return listarMapeamentosSalvos(armazenamento);

  const chave = normalizarTermo(nome);
  const atuais = listarMapeamentosSalvos(armazenamento).filter((item) => normalizarTermo(item.banco) !== chave);
  const proximos = [...atuais, { banco: nome, mapeamento }].sort((a, b) => a.banco.localeCompare(b.banco, "pt-BR"));
  try {
    armazenamento?.setItem(CHAVE_MAPEAMENTOS, JSON.stringify(proximos));
  } catch {
    // Sem armazenamento: segue em memória na lista devolvida
  }
  return proximos;
}

/** Remove um mapeamento salvo pelo nome do banco. */
export function removerMapeamentoDoBanco(armazenamento: Armazenamento | null, banco: string): MapeamentoSalvo[] {
  const chave = normalizarTermo(banco);
  const proximos = listarMapeamentosSalvos(armazenamento).filter((item) => normalizarTermo(item.banco) !== chave);
  try {
    armazenamento?.setItem(CHAVE_MAPEAMENTOS, JSON.stringify(proximos));
  } catch {
    // Sem armazenamento
  }
  return proximos;
}
