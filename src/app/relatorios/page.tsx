import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SeloDoModo } from "@/componentes/selo-do-modo";
import { TelaDosRelatorios } from "./relatorios";

export const metadata: Metadata = { title: "Relatórios — Gerenciador de Despesas" };

export default function PaginaDosRelatorios() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 pt-10 pb-16">
      <Link href="/" className="w-fit text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
        ← Início
      </Link>
      <SeloDoModo />
      <h1 className="text-3xl font-semibold tracking-tight">Relatórios</h1>
      {/* A tela lê o mês pedido no endereço (?mes=): o resto da página sai pronto do build */}
      <Suspense fallback={<p className="text-sm text-zinc-500">Carregando…</p>}>
        <TelaDosRelatorios />
      </Suspense>
    </main>
  );
}
