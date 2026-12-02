// Como a tela mostra o código de ligar o Telegram.

/** "123456" → "123 456": dois blocos de três leem e digitam melhor. */
export function codigoSeparado(codigo: string): string {
  return `${codigo.slice(0, 3)} ${codigo.slice(3)}`;
}

/** O que a pessoa manda para o bot. */
export function comandoDeVincular(codigo: string): string {
  return `/vincular ${codigo}`;
}

/** O código já venceu? */
export function codigoVenceu(expiraEm: string, agora: Date): boolean {
  return new Date(expiraEm).getTime() <= agora.getTime();
}

const HORA = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** "14:32", no relógio de São Paulo. */
export function horaDeSaoPaulo(instante: string): string {
  return HORA.format(new Date(instante));
}
