import type { Metadata } from "next";
import { BotaoEntrarComoVisitante } from "@/componentes/demo";
import { SeloDoModo } from "@/componentes/selo-do-modo";
import { MODO } from "@/lib/modo";
import { FormularioDeEntrada } from "./entrar";

export const metadata: Metadata = { title: "Entrar — Gerenciador de Despesas" };

export default function Entrar() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-16">
      <SeloDoModo />
      <h1 className="text-3xl font-semibold tracking-tight">Gerenciador de Despesas</h1>

      {MODO === "demo" ? (
        <>
          <p className="text-lg leading-relaxed text-zinc-600 dark:text-zinc-400">
            Lance um gasto em segundos — digitando <span className="font-medium text-zinc-900 dark:text-zinc-100">50 ifood</span> — e
            veja no fim do mês quanto a família gastou, em quê e por quem.
          </p>
          <p className="leading-relaxed text-zinc-600 dark:text-zinc-400">
            Você entra numa família de exemplo, com seis meses de gastos, e pode lançar, editar e apagar à vontade.
          </p>
          <BotaoEntrarComoVisitante />
          <p className="text-sm text-zinc-500">
            Na versão da família, cada pessoa entra com e-mail e senha, e só quem o admin da família cadastrou.
          </p>
        </>
      ) : (
        <>
          <p className="text-lg leading-relaxed text-zinc-600 dark:text-zinc-400">
            Entre com o e-mail e a senha que o admin da família criou para você.
          </p>
          <FormularioDeEntrada />
          <p className="text-sm text-zinc-500">
            Esqueceu a senha ou ainda não tem acesso? Fale com o admin da família.
          </p>
        </>
      )}
    </main>
  );
}
