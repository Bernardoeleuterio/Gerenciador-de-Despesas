import type { Situacao } from "@/lib/orcamento";

/**
 * O ícone que vai junto da cor do orçamento: a cor sozinha não diz nada para
 * quem não distingue âmbar de vermelho. Perto do limite, um triângulo; passou,
 * um círculo; tranquilo (ou meta em dia), um visto. Sempre com texto ao lado:
 * o ícone é decorativo.
 */
export function IconeDaSituacao(props: { situacao: Situacao; className?: string }) {
  const { situacao, className = "size-4" } = props;
  if (situacao === "perto") {
    return (
      <svg aria-hidden viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M8 2.2 14.4 13.4H1.6Z" strokeLinejoin="round" />
        <path d="M8 6.4v3.2" strokeLinecap="round" />
        <circle cx="8" cy="11.4" r="0.4" fill="currentColor" />
      </svg>
    );
  }
  if (situacao === "passou") {
    return (
      <svg aria-hidden viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="8" cy="8" r="6.4" />
        <path d="M8 4.8v3.8" strokeLinecap="round" />
        <circle cx="8" cy="11" r="0.4" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="m3.4 8.4 3 3 6.2-6.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
