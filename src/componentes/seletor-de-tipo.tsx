"use client";

import { useId } from "react";
import type { TipoLancamento } from "@/lib/dados";

const TIPOS: { tipo: TipoLancamento; nome: string; marcado: string }[] = [
  {
    tipo: "despesa",
    nome: "Gasto",
    marcado: "peer-checked:bg-zinc-900 peer-checked:text-white dark:peer-checked:bg-zinc-100 dark:peer-checked:text-zinc-900",
  },
  {
    tipo: "receita",
    nome: "Receita",
    marcado:
      "peer-checked:bg-emerald-700 peer-checked:text-white dark:peer-checked:bg-emerald-400 dark:peer-checked:text-emerald-950",
  },
];

/** "Gasto | Receita": dois botões de rádio com cara de chave, para as setas do teclado funcionarem. */
export function SeletorDeTipo(props: { tipo: TipoLancamento; onTrocar: (tipo: TipoLancamento) => void }) {
  const { tipo, onTrocar } = props;
  const nome = useId();

  return (
    <fieldset>
      <legend className="sr-only">Tipo</legend>
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-300 p-1 text-sm dark:border-zinc-700">
        {TIPOS.map((opcao) => (
          <label key={opcao.tipo}>
            <input
              type="radio"
              name={nome}
              className="peer sr-only"
              checked={tipo === opcao.tipo}
              onChange={() => onTrocar(opcao.tipo)}
            />
            <span
              className={`flex cursor-pointer items-center justify-center rounded-md px-3 py-1.5 font-medium text-zinc-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-zinc-900 dark:text-zinc-400 dark:peer-focus-visible:outline-zinc-100 ${opcao.marcado}`}
            >
              {opcao.nome}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
