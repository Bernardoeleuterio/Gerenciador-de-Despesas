import { dividirEmParcelas } from "@/lib/cartao";
import { formatarReais, nomeDoDia } from "@/lib/formato";
import type { Catalogo } from "@/lib/lancamento-rapido/interpretar";
import type { Bloqueio, Previa } from "@/lib/lancamento-rapido/previa";
import type { LinhaDoBot } from "./tipos";

// O que o bot escreve. Texto puro, sem Markdown nem HTML: nada a escapar, e a
// descrição de quem mandou nunca vira formatação.

export const AJUDA =
  "Mande o gasto como no app, e confirme com ✅:\n" +
  "• 50 ifood\n" +
  "• 32,90 farmácia ontem\n" +
  "• 600 geladeira 10x cartão\n" +
  "• +3500 salário\n" +
  "• 120 restaurante #viagem-praia\n\n" +
  "No grupo da família, o bot só responde ao que parece um lançamento: comece pelo valor (50 ifood) ou diga a categoria (ifood 50).";

export const COMO_LIGAR =
  "Este é o bot do Gerenciador de Despesas, só para a família.\n\n" +
  "Para ligar o seu Telegram: no app, abra Telegram › Gerar código e mande aqui /vincular e o código, como em /vincular 123456.";

export const LIGAR_SO_NO_PRIVADO = "Para não mostrar o código a ninguém, mande o /vincular na conversa com o bot, não no grupo.";

export const CODIGO_NAO_VALE = "Esse código não vale: ele vence em 10 minutos e serve uma vez só. Gere outro no app.";

export const TENTATIVAS_DEMAIS = "Tentativas demais. Espere uns minutos e tente de novo.";

export function ligado(apelido: string): string {
  return `Pronto, ${apelido}! Seu Telegram está ligado. O que você mandar aqui entra no app em seu nome, depois do ✅.\n\n${AJUDA}`;
}

/** Por que a mensagem não virou prévia — ou null, quando é melhor não dizer nada. */
export function textoDoBloqueio(bloqueio: Bloqueio, previa: Previa): string | null {
  switch (bloqueio) {
    case "vazio":
      return null;
    case "sem-valor":
      return "Faltou o valor. Por exemplo: 50 ifood";
    case "valor-ambiguo": {
      const valores = previa.valoresPossiveis.map((valor) => formatarReais(valor.valorCentavos)).join(" ou ");
      return `Qual é o valor: ${valores}? Mande de novo com "R$" na frente do valor, como em: 2 pizzas R$ 80`;
    }
    case "receita-parcelada":
      return "Receita não entra parcelada. Mande de novo sem as parcelas.";
    case "parcela-sem-valor":
      return "Parcelas demais para esse valor: cada uma precisa de pelo menos um centavo.";
    case "sem-categoria":
      return "Não achei a categoria. Mande de novo dizendo o que foi, como em: 50 mercado";
  }
}

/** "10x de R$ 60,00", ou "3x: R$ 33,34 e 2x de R$ 33,33" quando os centavos não dividem certo. */
function textoDasParcelas(linhas: LinhaDoBot[]): string {
  const [primeira, segunda] = linhas;
  if (primeira.valor_centavos === segunda.valor_centavos) {
    return `${linhas.length}x de ${formatarReais(primeira.valor_centavos)}`;
  }
  return `${linhas.length}x: ${formatarReais(primeira.valor_centavos)} e ${linhas.length - 1}x de ${formatarReais(segunda.valor_centavos)}`;
}

/**
 * A prévia como o bot mostra, uma informação por linha. `linhas` são os
 * lançamentos que o ✅ grava (as parcelas, numa compra parcelada).
 */
export function textoDaPrevia(previa: Previa, linhas: LinhaDoBot[], catalogo: Catalogo, hoje: string): string {
  const total = linhas.reduce((soma, linha) => soma + linha.valor_centavos, 0);
  const categoria = catalogo.categorias.find((c) => c.id === previa.categoriaId)?.nome ?? "";
  const partes = [
    previa.tipo === "receita"
      ? `💰 Receita de ${formatarReais(total)} · ${categoria}`
      : `💸 ${formatarReais(total)} · ${categoria}`,
  ];
  if (linhas.length > 1) partes.push(`🗓️ ${textoDasParcelas(linhas)}`);
  partes.push(`📝 ${linhas[0].descricao}`);
  partes.push(`📅 ${nomeDoDia(linhas[0].data, hoje)}`);

  const conta = catalogo.contas.find((c) => c.id === previa.contaId);
  if (conta) {
    partes.push(`💳 ${conta.nome}`);
  } else if (previa.contasPossiveis.length > 1) {
    const nomes = previa.contasPossiveis.map((id) => catalogo.contas.find((c) => c.id === id)?.nome).filter(Boolean);
    partes.push(`💳 Qual cartão? ${nomes.join(" ou ")} — para dizer, ✏️ e mande com o nome`);
  }
  if (previa.tags.length > 0) partes.push(`🏷️ ${previa.tags.map((tag) => `#${tag}`).join(" ")}`);
  return partes.join("\n");
}

export const PERGUNTA = "Lançar?";
export const DESCARTADA = "✏️ Descartado. Mande de novo, do jeito certo — por exemplo: 50 ifood ontem pix";
export const NAO_E_SUA = "Essa prévia não está mais valendo, ou não é sua.";
export const RECUSADA = "Não deu para lançar: o app recusou. Confira e mande de novo.";
export const AUDIO_GRANDE = "Áudio longo demais: mande até 1 minuto (ou escreva o gasto).";
export const AUDIO_NAO_ENTENDI = "Não consegui entender o áudio. Tente mandar de novo ou escrever, como em: 50 ifood";
export const AUDIO_DESLIGADO =
  "Áudio precisa da IA ligada no servidor. Por enquanto, escreva o gasto, como em: 50 ifood";
export const LLM_INDISPONIVEL = "Não consegui interpretar agora. Mande no formato rápido, como em: 50 ifood";

export function cabecalhoDoAudio(transcricao: string): string {
  return `🎤 "${transcricao}"\n\n`;
}

export function lancado(textoDaPrevia: string, quantos: number): string {
  return `✅ ${quantos > 1 ? `Lançado, em ${quantos} parcelas` : "Lançado"}\n${textoDaPrevia}`;
}

/** As linhas de uma prévia pronta: o lançamento, ou uma por parcela, ligadas pelo mesmo parcelamento. */
export function linhasDaPrevia(previa: Previa, novoParcelamento: () => string): LinhaDoBot[] {
  const novo = previa.novo!;
  const linha: LinhaDoBot = {
    tipo: novo.tipo,
    valor_centavos: novo.valorCentavos,
    data: novo.data,
    descricao: novo.descricao,
    categoria_id: novo.categoriaId,
    conta_id: novo.contaId ?? null,
    pago_por: novo.pagoPor ?? null,
    tags: novo.tags ?? [],
  };
  if (previa.parcelas <= 1) return [linha];
  const parcelamento = novoParcelamento();
  return dividirEmParcelas(novo.valorCentavos, previa.parcelas, novo.data).map((parcela) => ({
    ...linha,
    valor_centavos: parcela.valorCentavos,
    data: parcela.data,
    parcelamento_id: parcelamento,
    parcela_num: parcela.numero,
    parcela_total: previa.parcelas,
  }));
}

/**
 * No grupo, todo mundo conversa: o bot só responde ao que parece um
 * lançamento — começa pelo valor ("50 ifood", "+3500 salário", "R$ 20 pão")
 * ou diz uma categoria que o app reconhece ("ifood 50"). Assim "chego em 10
 * minutos" não vira gasto.
 */
export function pareceLancamento(texto: string, previa: Previa): boolean {
  if (/^\s*(?:\+|r\$\s*)?\d/i.test(texto)) return true;
  return previa.categoriaPor !== null && (previa.valorCentavos !== null || previa.valoresPossiveis.length > 0);
}
