"use client";

import { useEffect } from "react";
import { IconeDaSituacao } from "@/componentes/icone-da-situacao";

export interface Aviso {
  /** Muda a cada aviso: reinicia o tempo na tela. */
  chave: string;
  texto: string;
  /** O que o botão "Desfazer" faz, quando dá para desfazer. */
  desfazer?: () => void;
  /** Um aviso do orçamento junto ("Mercado chegou a 85% do limite."): fica mais tempo, para dar para ler. */
  alerta?: { texto: string; situacao: "perto" | "passou" };
}

const DURACAO = 5_000;
const DURACAO_COM_ALERTA = 9_000;

/** "Gasto salvo. Desfazer" — some sozinho em alguns segundos. */
export function AvisoDesfazer(props: { aviso: Aviso | null; onSumir: () => void }) {
  const { aviso, onSumir } = props;

  useEffect(() => {
    if (!aviso) return;
    const relogio = window.setTimeout(onSumir, aviso.alerta ? DURACAO_COM_ALERTA : DURACAO);
    return () => window.clearTimeout(relogio);
  }, [aviso, onSumir]);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none flex justify-center px-4">
      {aviso && (
        <div
          className={`pointer-events-auto flex max-w-md items-center gap-4 bg-zinc-900 py-2 pr-2 pl-5 text-sm text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900 ${
            aviso.alerta ? "rounded-2xl" : "rounded-full"
          }`}
        >
          <div className="flex min-w-0 flex-col gap-1">
            <span>{aviso.texto}</span>
            {aviso.alerta && (
              <span
                className={`flex items-start gap-1.5 font-medium ${
                  aviso.alerta.situacao === "passou"
                    ? "text-red-300 dark:text-red-700"
                    : "text-amber-300 dark:text-amber-700"
                }`}
              >
                <IconeDaSituacao situacao={aviso.alerta.situacao} className="mt-0.5 size-4 shrink-0" />
                {aviso.alerta.texto}
              </span>
            )}
          </div>
          {aviso.desfazer && (
            <button
              type="button"
              className="shrink-0 rounded-full px-3 py-1.5 font-medium text-emerald-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white dark:text-emerald-700 dark:hover:bg-zinc-900/10"
              onClick={aviso.desfazer}
            >
              Desfazer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
