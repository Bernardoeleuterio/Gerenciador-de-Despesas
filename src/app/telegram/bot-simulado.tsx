"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { botaoPrincipal, campo, cartao, cartaoLista } from "@/componentes/estilos";
import { obterRepositorio, type Categoria } from "@/lib/dados";
import { formatarReais, nomeDoDia } from "@/lib/formato";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido/datas";
import {
  EXEMPLOS_AUDIO_DEMO,
  EXEMPLOS_DO_BOT,
  criarSimuladorDoBot,
  resumirLancadosPeloBot,
  type EstadoDoSimulador,
  type SimuladorDoBot,
  type TipoDeChatSimulado,
} from "@/lib/telegram/simulador";
import type { AudioSimuladoDemo } from "@/lib/llm/exemplos-demo";

const CHATS: { tipo: TipoDeChatSimulado; nome: string }[] = [
  { tipo: "private", nome: "Privado" },
  { tipo: "group", nome: "Grupo da família" },
];

/**
 * Painel que imita o chat do Telegram na demo: roda o mesmo motor do bot de
 * verdade no navegador, grava os lançamentos confirmados no repositório da demo
 * e não usa servidor nem chave.
 */
export function BotSimulado({ categorias }: { categorias: Categoria[] }) {
  const simuladorRef = useRef<SimuladorDoBot | null>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<EstadoDoSimulador | null>(null);
  const [chat, setChat] = useState<TipoDeChatSimulado>("private");
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const nomeSeletor = useId();

  useEffect(() => {
    let ativo = true;
    obterRepositorio().then((repo) => {
      if (!ativo) return;
      const simulador = criarSimuladorDoBot(repo);
      simuladorRef.current = simulador;
      setEstado(simulador.estado());
    });
    return () => {
      ativo = false;
    };
  }, []);

  const mensagensDoChat = estado ? estado.mensagens.filter((m) => m.chat === chat) : [];
  const quantidade = mensagensDoChat.length;

  useEffect(() => {
    const lista = listaRef.current;
    if (lista) lista.scrollTop = lista.scrollHeight;
  }, [quantidade, chat]);

  async function mandar(conteudo: string) {
    const simulador = simuladorRef.current;
    if (!simulador || ocupado || !conteudo.trim()) return;
    setOcupado(true);
    setTexto("");
    try {
      setEstado(await simulador.enviar(conteudo, chat));
    } finally {
      setOcupado(false);
    }
  }

  async function mandarAudio(audio: AudioSimuladoDemo) {
    const simulador = simuladorRef.current;
    if (!simulador || ocupado) return;
    setOcupado(true);
    try {
      setEstado(await simulador.enviarAudio(audio, chat));
    } finally {
      setOcupado(false);
    }
  }

  async function apertar(mensagemId: number, dados: string) {
    const simulador = simuladorRef.current;
    if (!simulador || ocupado) return;
    setOcupado(true);
    try {
      setEstado(await simulador.apertarBotao(mensagemId, dados, chat));
    } finally {
      setOcupado(false);
    }
  }

  if (!estado) return null;

  const itensLancados = resumirLancadosPeloBot(estado.lancados);
  const hoje = hojeEmSaoPaulo();
  const nomeDaCategoria = (id: string) => categorias.find((c) => c.id === id)?.nome ?? "";

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="titulo-simulador" className={`${cartao} flex flex-col gap-4`}>
        <div className="flex flex-col gap-1">
          <h2 id="titulo-simulador" className="font-medium">
            Bot da família (simulado)
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Roda no navegador com o mesmo parser do bot de verdade — sem servidor nem chave. O que você confirmar entra
            no mês da demonstração.
          </p>
        </div>

        <fieldset>
          <legend className="sr-only">Conversa do simulador</legend>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-300 p-1 text-sm dark:border-zinc-700">
            {CHATS.map((opcao) => (
              <label key={opcao.tipo}>
                <input
                  type="radio"
                  name={nomeSeletor}
                  className="peer sr-only"
                  checked={chat === opcao.tipo}
                  onChange={() => setChat(opcao.tipo)}
                />
                <span className="flex cursor-pointer items-center justify-center rounded-md px-3 py-1.5 font-medium text-zinc-600 peer-checked:bg-zinc-900 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-zinc-900 dark:text-zinc-400 dark:peer-checked:bg-zinc-100 dark:peer-checked:text-zinc-900 dark:peer-focus-visible:outline-zinc-100">
                  {opcao.nome}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div
          ref={listaRef}
          role="log"
          aria-live="polite"
          aria-label="Conversa com o bot"
          className="flex max-h-96 flex-col gap-3 overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
        >
          {mensagensDoChat.map((mensagem) =>
            mensagem.autor === "visitante" ? (
              <div
                key={mensagem.id}
                className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-emerald-700 px-3.5 py-2 text-sm whitespace-pre-line text-white dark:bg-emerald-600"
              >
                {mensagem.texto}
              </div>
            ) : (
              <div
                key={mensagem.id}
                className={`flex max-w-[90%] flex-col gap-1.5 self-start ${mensagem.botoes ? "w-full" : ""}`}
              >
                <div className="rounded-2xl rounded-bl-sm border border-zinc-200 bg-white px-3.5 py-2 text-sm leading-relaxed whitespace-pre-line text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
                  {mensagem.texto}
                </div>
                {mensagem.botoes && (
                  <div className="flex flex-col gap-1.5">
                    {mensagem.botoes.map((linha, indice) => (
                      <div key={indice} className="flex gap-1.5">
                        {linha.map((botao) => (
                          <button
                            key={botao.dados}
                            type="button"
                            disabled={ocupado}
                            onClick={() => void apertar(mensagem.id, botao.dados)}
                            className="flex-1 cursor-pointer rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs font-medium whitespace-nowrap text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus-visible:outline-zinc-100"
                          >
                            {botao.texto}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ),
          )}
        </div>

        {estado.aviso && (
          <p role="status" className="text-center text-xs font-medium text-emerald-700 dark:text-emerald-400">
            {estado.aviso}
          </p>
        )}

        <div className="flex flex-wrap gap-1.5" aria-label="Exemplos rápidos">
          {EXEMPLOS_DO_BOT[chat].map((exemplo) => (
            <button
              key={exemplo}
              type="button"
              disabled={ocupado}
              onClick={() => void mandar(exemplo)}
              className="cursor-pointer rounded-full border border-zinc-200 px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:focus-visible:outline-zinc-100"
            >
              {exemplo}
            </button>
          ))}
          {chat === "private" &&
            EXEMPLOS_AUDIO_DEMO.map((audio) => (
              <button
                key={audio.rotulo}
                type="button"
                disabled={ocupado}
                onClick={() => void mandarAudio(audio)}
                className="cursor-pointer rounded-full border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs text-emerald-900 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
              >
                {audio.rotulo}
              </button>
            ))}
        </div>

        {chat === "private" && (
          <p className="text-xs text-zinc-500">
            Na demonstração, o LLM fica desligado (sem chave nem custo): as frases soltas e os áudios acima usam
            respostas gravadas, passando pela mesma validação Zod e confirmação ✅.
          </p>
        )}

        <form
          className="flex gap-2"
          onSubmit={(evento) => {
            evento.preventDefault();
            void mandar(texto);
          }}
        >
          <input
            type="text"
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            aria-label="Mensagem para o bot"
            placeholder={chat === "group" ? "Ex.: 50 ifood ou chego em 10 min" : "Ex.: 50 ifood"}
            className={campo}
          />
          <button type="submit" disabled={ocupado || !texto.trim()} className={`${botaoPrincipal} shrink-0`}>
            Enviar
          </button>
        </form>
      </section>

      {itensLancados.length > 0 && (
        <section aria-labelledby="titulo-lancados-bot" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="titulo-lancados-bot" className="text-sm font-medium text-zinc-500">
              Lançados pelo bot
            </h2>
            <Link
              href="/"
              className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
            >
              Ver no mês →
            </Link>
          </div>
          <ul className={cartaoLista}>
            {itensLancados.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{item.descricao}</p>
                  <p className="truncate text-xs text-zinc-500">
                    {nomeDaCategoria(item.categoriaId)} · {nomeDoDia(item.data, hoje)}
                    {item.parcelas > 1 ? ` · ${item.parcelas}x` : ""}
                    {item.tags.length > 0 ? ` · ${item.tags.map((t) => `#${t}`).join(" ")}` : ""}
                  </p>
                </div>
                <span
                  className={`shrink-0 font-medium tabular-nums ${
                    item.tipo === "receita" ? "text-emerald-700 dark:text-emerald-400" : ""
                  }`}
                >
                  {item.tipo === "receita" ? "+" : ""}
                  {formatarReais(item.totalCentavos)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
