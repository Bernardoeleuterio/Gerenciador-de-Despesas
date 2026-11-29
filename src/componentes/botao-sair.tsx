"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MODO } from "@/lib/modo";
import { sair } from "@/lib/supabase/navegador";
import { sairComoVisitante } from "@/lib/visitante";
import { botaoDiscreto } from "./estilos";

/**
 * Na família, sai da conta do Google. Na demo, volta para a entrada — os
 * dados de exemplo continuam no navegador.
 */
export function BotaoSair() {
  const [saindo, setSaindo] = useState(false);
  const router = useRouter();

  function aoSair() {
    if (MODO === "demo") {
      sairComoVisitante();
      router.replace("/entrar");
      return;
    }
    setSaindo(true);
    sair().catch(() => setSaindo(false));
  }

  return (
    <button type="button" className={botaoDiscreto} disabled={saindo} onClick={aoSair}>
      {saindo ? "Saindo…" : "Sair"}
    </button>
  );
}
