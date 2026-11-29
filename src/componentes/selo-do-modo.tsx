import { MODO } from "@/lib/modo";

/**
 * Deixa claro que os dados são os de verdade, da família. Na demo, quem
 * avisa é a faixa no alto de toda tela (FaixaDaDemo).
 */
export function SeloDoModo() {
  if (MODO === "demo") return null;
  return (
    <span className="w-fit rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">
      Modo família
    </span>
  );
}
