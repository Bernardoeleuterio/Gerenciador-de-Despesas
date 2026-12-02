/**
 * Entrega um arquivo montado no próprio navegador: o link de download aponta
 * para um blob na memória. Vale nos dois modos, e o arquivo não passa por
 * servidor nenhum.
 */
export function baixarArquivo(nome: string, conteudo: string, tipo = "text/csv;charset=utf-8"): void {
  const endereco = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const link = document.createElement("a");
  link.href = endereco;
  link.download = nome;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // O navegador já pegou o arquivo: o blob pode sair da memória
  window.setTimeout(() => URL.revokeObjectURL(endereco), 10_000);
}
