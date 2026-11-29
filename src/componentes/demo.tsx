"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { entrarComoVisitante, entrouComoVisitante } from "@/lib/visitante";
import { botaoPrincipal } from "./estilos";

/**
 * A faixa no alto de toda tela da demo. Fica presa no alto ao rolar, e a
 * altura dela vai para --altura-faixa: o que também prende no alto (o dia,
 * na lista) para logo abaixo dela, mesmo quando o texto quebra em duas linhas.
 */
export function FaixaDaDemo() {
  const faixa = useRef<HTMLElement>(null);

  useEffect(() => {
    const elemento = faixa.current;
    if (!elemento) return;
    const raiz = document.documentElement;
    const observador = new ResizeObserver(() => {
      raiz.style.setProperty("--altura-faixa", `${elemento.offsetHeight}px`);
    });
    observador.observe(elemento);
    return () => {
      observador.disconnect();
      raiz.style.removeProperty("--altura-faixa");
    };
  }, []);

  return (
    <aside
      ref={faixa}
      aria-label="Demonstração"
      className="sticky top-0 z-20 border-b border-amber-200 bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-balance text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      Modo demonstração — dados fictícios, nada sai do seu navegador
    </aside>
  );
}

/**
 * Como o login da família: quem ainda não entrou vai para a entrada, e quem
 * já entrou não fica nela.
 */
export function PortaDaDemo() {
  const caminho = usePathname();
  const router = useRouter();

  useEffect(() => {
    const naEntrada = caminho === "/entrar";
    const entrou = entrouComoVisitante();
    if (!entrou && !naEntrada) router.replace("/entrar");
    else if (entrou && naEntrada) router.replace("/");
  }, [caminho, router]);

  return null;
}

export function BotaoEntrarComoVisitante() {
  const router = useRouter();
  return (
    <button
      type="button"
      className={`${botaoPrincipal} w-fit`}
      onClick={() => {
        entrarComoVisitante();
        router.replace("/");
      }}
    >
      Entrar como visitante
    </button>
  );
}
