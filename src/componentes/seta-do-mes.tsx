import { botaoDiscreto } from "@/componentes/estilos";

/** A seta de ir para o mês anterior ou para o próximo, nas telas que andam pelos meses. */
export function SetaDoMes(props: { direcao: "anterior" | "seguinte"; disabled?: boolean; onClick: () => void }) {
  const anterior = props.direcao === "anterior";
  return (
    <button
      type="button"
      aria-label={anterior ? "Mês anterior" : "Próximo mês"}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`${botaoDiscreto} size-11 px-0`}
    >
      <svg aria-hidden viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
        <path d={anterior ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
