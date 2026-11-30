"use client";

import { type FormEvent, useState } from "react";
import { botaoPrincipal, campo } from "@/componentes/estilos";
import { MENSAGEM_DA_FALHA, type FalhaNaEntrada } from "@/lib/supabase/entrada";
import { entrarComSenha } from "@/lib/supabase/navegador";

/**
 * E-mail e senha, que o admin da família criou: ninguém cria a própria conta.
 * Os nomes e o autocomplete dos campos deixam o celular guardar a senha.
 */
export function FormularioDeEntrada() {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [entrando, setEntrando] = useState(false);
  const [falha, setFalha] = useState<FalhaNaEntrada | null>(null);

  async function entrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setEntrando(true);
    setFalha(null);
    const motivo = await entrarComSenha(email, senha);
    if (motivo) {
      setFalha(motivo);
      setEntrando(false);
      return;
    }
    // Carga completa: o servidor já encontra a sessão nos cookies
    window.location.replace(new URL("/", window.location.href));
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={entrar}>
      <label className="flex flex-col gap-1 text-sm">
        E-mail
        <input
          className={campo}
          type="email"
          name="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Senha
        <input
          className={campo}
          type={mostrarSenha ? "text" : "password"}
          name="senha"
          autoComplete="current-password"
          required
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
        />
      </label>
      <label className="flex w-fit items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
        <input type="checkbox" checked={mostrarSenha} onChange={(e) => setMostrarSenha(e.target.checked)} />
        Mostrar a senha
      </label>
      {falha && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {MENSAGEM_DA_FALHA[falha]}
        </p>
      )}
      <button type="submit" className={`${botaoPrincipal} w-fit`} disabled={entrando}>
        {entrando ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
