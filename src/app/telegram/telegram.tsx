"use client";

import { useCallback, useEffect, useState } from "react";
import { AvisoSemFamilia } from "@/componentes/aviso-sem-familia";
import { mensagemDoErro, semFamilia } from "@/componentes/erros";
import { botaoDiscreto, botaoPerigo, botaoPrincipal, cartao, cartaoLista } from "@/componentes/estilos";
import { obterRepositorio, type Categoria, type CodigoTelegram, type Membro, type VinculoTelegram } from "@/lib/dados";
import { MODO } from "@/lib/modo";
import { codigoSeparado, codigoVenceu, comandoDeVincular, horaDeSaoPaulo } from "@/lib/telegram/codigo";
import { BotSimulado } from "./bot-simulado";

interface Dados {
  eu: Membro;
  membros: Membro[];
  categorias: Categoria[];
  vinculos: VinculoTelegram[];
}

type Estado =
  | { tipo: "carregando" }
  | { tipo: "pronto"; dados: Dados }
  | { tipo: "sem-familia" }
  | { tipo: "falhou"; mensagem: string };

async function buscarDados(): Promise<Dados> {
  const repo = await obterRepositorio();
  const [eu, membros, categorias, vinculos] = await Promise.all([
    repo.euMesmo(),
    repo.membros(),
    repo.categorias(),
    repo.vinculosTelegram(),
  ]);
  return { eu, membros, categorias, vinculos };
}

function estadoDoErro(erro: unknown): Estado {
  return semFamilia(erro) ? { tipo: "sem-familia" } : { tipo: "falhou", mensagem: mensagemDoErro(erro) };
}

/** Lançar pelo Telegram: o código para ligar o Telegram de cada um, e quem já ligou. */
export function Telegram() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });

  const recarregar = useCallback(async () => {
    try {
      setEstado({ tipo: "pronto", dados: await buscarDados() });
    } catch (erro) {
      setEstado(estadoDoErro(erro));
    }
  }, []);

  useEffect(() => {
    let ativo = true;
    buscarDados().then(
      (dados) => ativo && setEstado({ tipo: "pronto", dados }),
      (erro: unknown) => ativo && setEstado(estadoDoErro(erro)),
    );
    return () => {
      ativo = false;
    };
  }, []);

  if (estado.tipo === "carregando") return <p className="text-sm text-zinc-500">Carregando…</p>;
  if (estado.tipo === "sem-familia") return <AvisoSemFamilia />;
  if (estado.tipo === "falhou") {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p role="alert">{estado.mensagem}</p>
        <button type="button" className={`${botaoDiscreto} w-fit`} onClick={() => void recarregar()}>
          Tentar de novo
        </button>
      </div>
    );
  }

  const { eu, membros, categorias, vinculos } = estado.dados;
  const meu = vinculos.some((vinculo) => vinculo.membroId === eu.id);

  return (
    <div className="flex flex-col gap-8">
      <p className="-mt-3 text-zinc-600 dark:text-zinc-400">
        Mande <strong className="font-medium text-zinc-900 dark:text-zinc-100">50 ifood</strong> para o bot da família,
        aperte ✅ Confirmar, e o gasto entra no app na hora — com o mesmo jeito de escrever do campo de lançamento.
      </p>

      {MODO === "demo" && <BotSimulado categorias={categorias} />}

      <GerarCodigo jaLigado={meu} />

      <ListaDeVinculos eu={eu} membros={membros} vinculos={vinculos} depoisDeMudar={recarregar} />

      <section aria-labelledby="titulo-grupo" className="flex flex-col gap-2 text-sm text-zinc-600 dark:text-zinc-400">
        <h2 id="titulo-grupo" className="font-medium text-zinc-900 dark:text-zinc-100">
          No grupo da família
        </h2>
        <p>
          Ponha o bot no grupo, e cada pessoa liga o próprio Telegram antes, na conversa com o bot. No grupo, o bot só
          responde ao que parece um lançamento — que começa pelo valor (50 ifood) ou diz a categoria (ifood 50) — e só a
          quem ligou o Telegram. O ✅ de cada prévia é só de quem mandou.
        </p>
      </section>
    </div>
  );
}

function GerarCodigo({ jaLigado }: { jaLigado: boolean }) {
  const [codigo, setCodigo] = useState<CodigoTelegram | null>(null);
  const [vencido, setVencido] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  // O código vence em dez minutos: a tela confere de tempos em tempos
  useEffect(() => {
    if (!codigo) return;
    const conferir = () => setVencido(codigoVenceu(codigo.expiraEm, new Date()));
    conferir();
    const intervalo = setInterval(conferir, 5_000);
    return () => clearInterval(intervalo);
  }, [codigo]);

  async function gerar() {
    setOcupado(true);
    setErro(null);
    setCopiado(false);
    try {
      setCodigo(await (await obterRepositorio()).gerarCodigoTelegram());
      setVencido(false);
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
    } catch {
      setCopiado(false); // sem permissão de copiar: o comando está à vista
    }
  }

  return (
    <section aria-labelledby="titulo-ligar" className={`${cartao} flex flex-col gap-4`}>
      <div>
        <h2 id="titulo-ligar" className="font-medium">
          {jaLigado ? "Ligar outro Telegram" : "Ligar o seu Telegram"}
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Gere um código e mande para o bot, na conversa com ele. O código vale 10 minutos e serve uma vez só.
        </p>
      </div>

      {codigo && !vencido && (
        <div className="flex flex-col gap-3" role="status">
          <p className="text-center font-mono text-4xl font-semibold tracking-widest tabular-nums">
            <span className="sr-only">Código: </span>
            {codigoSeparado(codigo.codigo)}
          </p>
          <p className="text-center text-sm text-zinc-600 dark:text-zinc-400">
            Mande para o bot: <code className="font-mono text-zinc-900 dark:text-zinc-100">{comandoDeVincular(codigo.codigo)}</code>
            <br />
            Vale até {horaDeSaoPaulo(codigo.expiraEm)}.
          </p>
          <button
            type="button"
            className={`${botaoDiscreto} self-center`}
            onClick={() => void copiar(comandoDeVincular(codigo.codigo))}
          >
            {copiado ? "Copiado" : "Copiar o comando"}
          </button>
        </div>
      )}
      {codigo && vencido && (
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
          O código venceu. Gere outro.
        </p>
      )}

      <button type="button" className={`${botaoPrincipal} w-fit`} disabled={ocupado} onClick={() => void gerar()}>
        {ocupado ? "Gerando…" : codigo ? "Gerar outro código" : "Gerar código"}
      </button>
      {erro && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {erro}
        </p>
      )}
    </section>
  );
}

function ListaDeVinculos(props: {
  eu: Membro;
  membros: Membro[];
  vinculos: VinculoTelegram[];
  depoisDeMudar: () => Promise<void>;
}) {
  const { eu, membros, vinculos, depoisDeMudar } = props;
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function desligar(vinculo: VinculoTelegram) {
    setOcupado(vinculo.id);
    setErro(null);
    try {
      await (await obterRepositorio()).desvincularTelegram(vinculo.id);
      await depoisDeMudar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setOcupado(null);
    }
  }

  const apelido = (id: string) => membros.find((membro) => membro.id === id)?.apelido ?? "Alguém que saiu";

  return (
    <section aria-labelledby="titulo-ligados" className="flex flex-col gap-3">
      <h2 id="titulo-ligados" className="text-sm font-medium text-zinc-500">
        Telegram ligado
      </h2>
      {vinculos.length === 0 ? (
        <p className="text-sm text-zinc-500">Ninguém da família ligou o Telegram ainda.</p>
      ) : (
        <ul className={cartaoLista}>
          {vinculos.map((vinculo) => {
            const podeDesligar = vinculo.membroId === eu.id || eu.papel === "admin";
            return (
              <li key={vinculo.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate">
                    {apelido(vinculo.membroId)}
                    {vinculo.membroId === eu.id && <span className="text-zinc-500"> (você)</span>}
                  </p>
                  <p className="truncate text-sm text-zinc-500">{vinculo.nome}</p>
                </div>
                {podeDesligar && (
                  <button
                    type="button"
                    className={botaoPerigo}
                    disabled={ocupado === vinculo.id}
                    aria-label={`Desligar o Telegram ${vinculo.nome}`}
                    onClick={() => void desligar(vinculo)}
                  >
                    Desligar
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {erro && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {erro}
        </p>
      )}
    </section>
  );
}
