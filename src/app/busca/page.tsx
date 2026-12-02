import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SeloDoModo } from "@/componentes/selo-do-modo";
import { TelaDaBusca } from "./busca";

export const metadata: Metadata = { title: "Busca — Gerenciador de Despesas" };

export default function PaginaDaBusca() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 pt-10 pb-16">
      <Link href="/" className="w-fit text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
        ← Início
      </Link>
      <SeloDoModo />
      <h1 className="text-3xl font-semibold tracking-tight">Busca</h1>
      {/* A tela lê a busca pedida no endereço (?q=): o resto da página sai pronto do build */}
      <Suspense fallback={<p className="text-sm text-zinc-500">Carregando…</p>}>
        <TelaDaBusca />
      </Suspense>
    </main>
  );
}
