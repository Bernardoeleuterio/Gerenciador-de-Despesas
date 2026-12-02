"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { AvisoSemFamilia } from "@/componentes/aviso-sem-familia";
import { baixarArquivo } from "@/componentes/baixar";
import { Campo } from "@/componentes/campo";
import { mensagemDoErro, semFamilia } from "@/componentes/erros";
import { botaoDiscreto, campo } from "@/componentes/estilos";
import {
  ATALHOS_DE_PERIODO,
  buscar,
  entenderConsulta,
  periodoDoAtalho,
  tagsEmUso,
  temCriterio,
  type AtalhoDePeriodo,
  type Filtros,
} from "@/lib/busca";
import { obterRepositorio, type Categoria, type Conta, type Lancamento, type Membro } from "@/lib/dados";
import { TODO_O_PERIODO, lancamentosEmCsv, nomeDoCsv } from "@/lib/exportar";
import { formatarReais, tituloDoDia } from "@/lib/formato";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido";
import { agruparPorDia, resumir } from "@/lib/resumo";
import { escreverTags } from "@/lib/tags";

interface Dados {
  hoje: string;
  categorias: Categoria[];
  membros: Membro[];
  contas: Conta[];
  /** Todos os lançamentos da família, do mais recente para o mais antigo. */
  lancamentos: Lancamento[];
}

type Estado =
  | { tipo: "carregando" }
  | { tipo: "pronto"; dados: Dados }
  | { tipo: "sem-familia" }
  | { tipo: "falhou"; mensagem: string };

async function buscarDados(): Promise<Dados> {
  const repo = await obterRepositorio();
  const [categorias, membros, contas, lancamentos] = await Promise.all([
    repo.categorias(),
    repo.membros(),
    repo.contas(),
    repo.lancamentosEntre(TODO_O_PERIODO.de, TODO_O_PERIODO.ate),
  ]);
  return { hoje: hojeEmSaoPaulo(), categorias, membros, contas, lancamentos };
}

// Os valores dos selects que não são um id: "qualquer um", "ninguém", "sem conta"
const QUALQUER = "";
const NINGUEM = "ninguem";
const SEM_CONTA = "sem-conta";

/** Quantos lançamentos a lista mostra; o total e o CSV contam todos. */
const NA_TELA = 200;

function quantos(numero: number): string {
  return numero === 1 ? "1 lançamento" : `${numero.toLocaleString("pt-BR")} lançamentos`;
}

/**
 * A busca em todos os lançamentos da família: por palavras da descrição, por
 * #tag (o que junta os gastos de uma viagem, de categorias diferentes) e por
 * categoria, pessoa, conta e período. O total sai do resumo.ts, e o resultado
 * baixa em CSV.
 */
export function TelaDaBusca() {
  const id = useId();
  const parametros = useSearchParams();
  // A busca pedida no endereço (/busca?q=%23viagem-praia) vale ao abrir
  const [texto, setTexto] = useState(() => parametros.get("q") ?? "");
  const [categoriaId, setCategoriaId] = useState(QUALQUER);
  const [pessoa, setPessoa] = useState(QUALQUER);
  const [conta, setConta] = useState(QUALQUER);
  const [periodo, setPeriodo] = useState<AtalhoDePeriodo | "datas">("tudo");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });

  useEffect(() => {
    let ativo = true;
    buscarDados().then(
      (dados) => ativo && setEstado({ tipo: "pronto", dados }),
      (erro: unknown) =>
        ativo &&
        setEstado(semFamilia(erro) ? { tipo: "sem-familia" } : { tipo: "falhou", mensagem: mensagemDoErro(erro) }),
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
        <button type="button" className={`${botaoDiscreto} w-fit`} onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
      </div>
    );
  }

  const { dados } = estado;
  const { hoje } = dados;
  const filtros: Filtros = {
    texto,
    categoriaId: categoriaId === QUALQUER ? undefined : categoriaId,
    pagoPor: pessoa === QUALQUER ? undefined : pessoa === NINGUEM ? null : pessoa,
    contaId: conta === QUALQUER ? undefined : conta === SEM_CONTA ? null : conta,
    ...(periodo === "datas" ? { de: de || undefined, ate: ate || undefined } : periodoDoAtalho(periodo, hoje)),
  };
  const criterio = temCriterio(filtros);
  const filtrosEmUso = [categoriaId !== QUALQUER, pessoa !== QUALQUER, conta !== QUALQUER, periodo !== "tudo"].filter(
    Boolean,
  ).length;
  const resultados = criterio ? buscar(dados.lancamentos, filtros) : [];
  const total = resumir(resultados);
  const tags = tagsEmUso(dados.lancamentos);
  // A tag que se buscou não se repete em cada linha: só as outras
  const buscadas = entenderConsulta(texto).tags;
  const categoria = new Map(dados.categorias.map((item) => [item.id, item]));
  const membro = new Map(dados.membros.map((item) => [item.id, item.apelido]));

  function limpar() {
    setTexto("");
    setCategoriaId(QUALQUER);
    setPessoa(QUALQUER);
    setConta(QUALQUER);
    setPeriodo("tudo");
    setDe("");
    setAte("");
  }

  return (
    <div className="flex flex-col gap-8">
      <form role="search" className="flex flex-col gap-4" onSubmit={(evento) => evento.preventDefault()}>
        <Campo id={`${id}-texto`} rotulo="Buscar" dica="Parte da descrição ou uma #tag. Sem acento e sem maiúscula, tanto faz.">
          <input
            id={`${id}-texto`}
            type="search"
            className={campo}
            autoComplete="off"
            autoCapitalize="none"
            enterKeyHint="search"
            placeholder="padaria, #viagem-praia"
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
          />
        </Campo>

        {tags.length > 0 && (
          <div className="flex flex-col gap-2">
            <p id={`${id}-tags`} className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
              Tags da família
            </p>
            <ul aria-labelledby={`${id}-tags`} className="flex flex-wrap gap-2">
              {tags.map(({ tag, quantos: vezes }) => {
                const escolhida = texto.trim() === `#${tag}`;
                return (
                  <li key={tag}>
                    <button
                      type="button"
                      aria-pressed={escolhida}
                      aria-label={`#${tag}, em ${quantos(vezes)}`}
                      onClick={() => setTexto(escolhida ? "" : `#${tag}`)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-zinc-100 ${
                        escolhida
                          ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                          : "border-dashed border-zinc-400 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      }`}
                    >
                      #{tag}
                      <span className="text-xs opacity-70 tabular-nums">{vezes}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Os filtros ficam fechados: no celular, a busca e o resultado vêm primeiro */}
        <details className="group">
          <summary className="w-fit cursor-pointer rounded-md py-1 text-sm font-medium text-zinc-700 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100 dark:focus-visible:outline-zinc-100">
            Filtros{filtrosEmUso > 0 && ` (${filtrosEmUso} em uso)`}
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Campo id={`${id}-categoria`} rotulo="Categoria">
              <select
                id={`${id}-categoria`}
                className={campo}
                value={categoriaId}
                onChange={(evento) => setCategoriaId(evento.target.value)}
              >
                <option value={QUALQUER}>Todas</option>
                {dados.categorias.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.icone ? `${item.icone} ${item.nome}` : item.nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo id={`${id}-pessoa`} rotulo="Quem pagou">
              <select id={`${id}-pessoa`} className={campo} value={pessoa} onChange={(evento) => setPessoa(evento.target.value)}>
                <option value={QUALQUER}>Qualquer pessoa</option>
                {dados.membros.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.apelido}
                  </option>
                ))}
                <option value={NINGUEM}>Ninguém em especial</option>
              </select>
            </Campo>
            <Campo id={`${id}-conta`} rotulo="Conta">
              <select id={`${id}-conta`} className={campo} value={conta} onChange={(evento) => setConta(evento.target.value)}>
                <option value={QUALQUER}>Qualquer conta</option>
                {dados.contas.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nome}
                  </option>
                ))}
                <option value={SEM_CONTA}>Sem conta</option>
              </select>
            </Campo>
            <Campo id={`${id}-periodo`} rotulo="Período">
              <select
                id={`${id}-periodo`}
                className={campo}
                value={periodo}
                onChange={(evento) => setPeriodo(evento.target.value as AtalhoDePeriodo | "datas")}
              >
                {(Object.keys(ATALHOS_DE_PERIODO) as AtalhoDePeriodo[]).map((atalho) => (
                  <option key={atalho} value={atalho}>
                    {ATALHOS_DE_PERIODO[atalho]}
                  </option>
                ))}
                <option value="datas">Escolher as datas</option>
              </select>
            </Campo>
            {periodo === "datas" && (
              <>
                <Campo id={`${id}-de`} rotulo="De">
                  <input id={`${id}-de`} type="date" className={campo} value={de} onChange={(evento) => setDe(evento.target.value)} />
                </Campo>
                <Campo id={`${id}-ate`} rotulo="Até">
                  <input id={`${id}-ate`} type="date" className={campo} value={ate} onChange={(evento) => setAte(evento.target.value)} />
                </Campo>
              </>
            )}
          </div>
        </details>
      </form>

      {!criterio ? (
        <p className="text-sm text-zinc-500">
          Escreva o que procura ou escolha um filtro: a busca olha todos os lançamentos da família, de todos os meses.
        </p>
      ) : (
        <section aria-labelledby={`${id}-resultado`} className="flex flex-col gap-4">
          <h2 id={`${id}-resultado`} className="sr-only">
            Resultado da busca
          </h2>
          <div>
            <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
              {resultados.length === 0 ? "Nada encontrado." : `${quantos(resultados.length)}.`}
            </p>
            {resultados.length > 0 && (
              <>
                <p className="mt-1 text-3xl leading-tight font-semibold tracking-tight tabular-nums">
                  {formatarReais(total.despesasCentavos)}
                </p>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  de gasto
                  {total.receitasCentavos > 0 && `, e ${formatarReais(total.receitasCentavos)} de receita`}
                  {total.despesasPrevistasCentavos > 0 && `; ${formatarReais(total.despesasPrevistasCentavos)} ainda a pagar`}
                  .
                </p>
              </>
            )}
          </div>
          <div className="-ml-3 flex flex-wrap gap-1">
            {resultados.length > 0 && (
              <button
                type="button"
                className={botaoDiscreto}
                onClick={() => baixarArquivo(nomeDoCsv({ buscaEm: hoje }), lancamentosEmCsv(resultados, dados))}
              >
                Baixar em CSV
              </button>
            )}
            <button type="button" className={botaoDiscreto} onClick={limpar}>
              Limpar a busca
            </button>
          </div>

          {agruparPorDia(resultados.slice(0, NA_TELA)).map((dia) => (
            <div key={dia.data}>
              <h3 id={`${id}-${dia.data}`} className="text-sm font-semibold">
                {tituloDoDia(dia.data, hoje)}
              </h3>
              <ul aria-labelledby={`${id}-${dia.data}`} className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {dia.lancamentos.map((lancamento) => {
                  const daCategoria = categoria.get(lancamento.categoriaId);
                  const receita = lancamento.tipo === "receita";
                  const quem = lancamento.pagoPor ? membro.get(lancamento.pagoPor) : undefined;
                  const detalhes = [
                    daCategoria?.nome ?? "Sem categoria",
                    escreverTags(lancamento.tags.filter((tag) => !buscadas.includes(tag))) || null,
                    quem ?? null,
                    lancamento.status === "previsto" ? (receita ? "a receber" : "a pagar") : null,
                  ].filter(Boolean);
                  return (
                    <li key={lancamento.id} className="flex items-center gap-3 py-2.5">
                      <span
                        aria-hidden
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800"
                      >
                        {daCategoria?.icone ?? "📦"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-baseline gap-1.5">
                          <span className="truncate">{lancamento.descricao}</span>
                          {lancamento.parcela && (
                            <>
                              <span className="sr-only">
                                , parcela {lancamento.parcela.numero} de {lancamento.parcela.total}
                              </span>
                              <span aria-hidden className="shrink-0 text-sm text-zinc-500 tabular-nums">
                                {lancamento.parcela.numero}/{lancamento.parcela.total}
                              </span>
                            </>
                          )}
                        </span>
                        <span className="block truncate text-sm text-zinc-500">{detalhes.join(" · ")}</span>
                      </span>
                      <span
                        className={`shrink-0 font-medium tabular-nums ${receita ? "text-emerald-700 dark:text-emerald-400" : ""}`}
                      >
                        {receita ? `+\u202f${formatarReais(lancamento.valorCentavos)}` : formatarReais(lancamento.valorCentavos)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {resultados.length > NA_TELA && (
            <p className="text-sm text-zinc-500">
              Aqui estão os {NA_TELA} mais recentes. O total e o CSV contam todos os {quantos(resultados.length)}.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
