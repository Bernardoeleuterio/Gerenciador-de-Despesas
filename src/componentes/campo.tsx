import type { ReactNode } from "react";

/**
 * Rótulo em cima, campo embaixo. O rótulo aponta para o campo (e não o
 * embrulha: embrulhando um select, o nome dele levaria junto todas as opções).
 */
export function Campo(props: { id: string; rotulo: string; dica?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <label htmlFor={props.id} className="font-medium text-zinc-600 dark:text-zinc-400">
        {props.rotulo}
      </label>
      {props.children}
      {props.dica && <p className="text-xs text-zinc-500">{props.dica}</p>}
    </div>
  );
}
