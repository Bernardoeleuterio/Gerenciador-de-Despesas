"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Uma folha que sobe de baixo (no computador, uma caixa no meio da tela). O
 * <dialog> nativo prende o foco aqui dentro; Esc e um toque no fundo
 * escurecido fecham — menos enquanto algo está sendo salvo.
 */
export function Folha(props: { tituloId: string; ocupado: boolean; onFechar: () => void; children: ReactNode }) {
  const { tituloId, ocupado, onFechar, children } = props;
  const folha = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const elemento = folha.current;
    elemento?.showModal();
    return () => elemento?.close();
  }, []);

  return (
    <dialog
      ref={folha}
      aria-labelledby={tituloId}
      // Esc: fecha pela tela, para o estado dela saber
      onCancel={(evento) => {
        evento.preventDefault();
        if (!ocupado) onFechar();
      }}
      onClick={(evento) => {
        if (evento.target === folha.current && !ocupado) onFechar();
      }}
      className="mx-auto mt-auto mb-0 max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-0 text-zinc-900 shadow-xl backdrop:bg-zinc-950/40 sm:mb-auto sm:rounded-2xl dark:bg-zinc-900 dark:text-zinc-100"
    >
      {children}
    </dialog>
  );
}
