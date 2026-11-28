// O mês como "AAAA-MM": é assim que a tela navega e o repositório filtra.

/** "2026-11-25" → "2026-11". */
export function mesDe(dia: string): string {
  return dia.slice(0, 7);
}

/** "2026-01" → "2025-12". */
export function mesAnterior(mes: string): string {
  return somarMeses(mes, -1);
}

/** "2026-12" → "2027-01". */
export function mesSeguinte(mes: string): string {
  return somarMeses(mes, 1);
}

function somarMeses(mes: string, quantos: number): string {
  const [ano, numero] = mes.split("-").map(Number);
  const contados = ano * 12 + (numero - 1) + quantos;
  return `${Math.floor(contados / 12)}-${String((contados % 12) + 1).padStart(2, "0")}`;
}
