// Como a tela fala de dinheiro e de datas, sempre do jeito brasileiro.

const REAIS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** 5000 → "R$ 50,00" (o espaço depois do R$ não quebra a linha). */
export function formatarReais(centavos: number): string {
  return REAIS.format(centavos / 100);
}

const MES = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const DIA_DA_SEMANA = new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "UTC" });
const DIA_E_MES = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" });
const DIA_MES_E_ANO = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function paraDate(dia: string): Date {
  const [ano, mes, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, d ?? 1));
}

/** Quantos dias o `dia` está antes de `hoje` (negativo se está depois). */
function diasAtras(dia: string, hoje: string): number {
  return Math.round((paraDate(hoje).getTime() - paraDate(dia).getTime()) / 86_400_000);
}

/** "novembro de 2026" → "Novembro de 2026": para títulos. */
export function comMaiuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** "segunda-feira" → "segunda": é assim que se fala. */
function diaDaSemana(dia: string): string {
  return DIA_DA_SEMANA.format(paraDate(dia)).replace("-feira", "");
}

/** "2026-11" → "novembro de 2026". */
export function nomeDoMes(mes: string): string {
  return MES.format(paraDate(mes));
}

/**
 * Como a tela chama um dia: "hoje", "ontem", "anteontem", o dia da semana
 * até seis dias atrás ("sexta"), "20/11" no mesmo ano ou "20/11/2025".
 */
export function nomeDoDia(dia: string, hoje: string): string {
  const dias = diasAtras(dia, hoje);
  if (dias === 0) return "hoje";
  if (dias === 1) return "ontem";
  if (dias === 2) return "anteontem";
  if (dias > 2 && dias < 7) return diaDaSemana(dia);
  const [ano, mes, d] = dia.split("-");
  return ano === hoje.slice(0, 4) ? `${d}/${mes}` : `${d}/${mes}/${ano}`;
}

/**
 * O título de um dia na lista do mês: "Hoje", "Ontem" ou "Sábado, 21 de
 * novembro" — com o ano só quando não é o ano de hoje.
 */
export function tituloDoDia(dia: string, hoje: string): string {
  const dias = diasAtras(dia, hoje);
  if (dias === 0) return "Hoje";
  if (dias === 1) return "Ontem";
  const data = (dia.slice(0, 4) === hoje.slice(0, 4) ? DIA_E_MES : DIA_MES_E_ANO).format(paraDate(dia));
  return `${comMaiuscula(diaDaSemana(dia))}, ${data}`;
}

/** 4590 → "45,90": o valor como a pessoa escreveria no campo. */
export function valorNoCampo(centavos: number): string {
  return (centavos / 100).toFixed(2).replace(".", ",");
}
