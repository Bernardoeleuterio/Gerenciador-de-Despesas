import type { Lancamento } from "@/lib/dados/repositorio";
import { somarDias } from "@/lib/lancamento-rapido/datas";

/**
 * Monta uma fatura CSV de exemplo (formato `date,title,amount`, como a do
 * Nubank) na demo: inclui um gasto já existente na família (com descrição
 * bancária parecida, para demonstrar a detecção de duplicado) e 3 compras novas.
 */
export function faturaDeExemploCsv(hoje: string, existentes: readonly Lancamento[]): string {
  const gastoExistente = existentes.find((l) => l.tipo === "despesa" && l.status === "pago");
  const linhas: string[] = ["date,title,amount"];

  if (gastoExistente) {
    const reais = (gastoExistente.valorCentavos / 100).toFixed(2);
    // Simula como o banco imprime o mesmo estabelecimento com sufixo e 1 dia de diferença
    linhas.push(`${gastoExistente.data},${gastoExistente.descricao.toUpperCase()} *BR,${reais}`);
  }

  linhas.push(
    `${hoje},UBER *TRIP,24.90`,
    `${somarDias(hoje, -1)},DROGASIL FARMACIA 142,45.50`,
    `${somarDias(hoje, -2)},NETFLIX.COM,55.90`,
  );

  return linhas.join("\n") + "\n";
}
