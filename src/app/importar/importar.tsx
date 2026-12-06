"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";
import { AvisoSemFamilia } from "@/componentes/aviso-sem-familia";
import { mensagemDoErro, semFamilia } from "@/componentes/erros";
import { aviso, botaoDiscreto, botaoPerigo, botaoPrincipal, campo, cartao, cartaoLista } from "@/componentes/estilos";
import {
  obterRepositorio,
  type Categoria,
  type Conta,
  type Membro,
  type Regra,
} from "@/lib/dados";
import { formatarReais, nomeDoDia } from "@/lib/formato";
import {
  extrairTransacoesCsv,
  parsearCsv,
  sugerirMapeamentoCsv,
  type ConvencaoDeSinal,
  type MapeamentoCsv,
  type TabelaCsv,
  type TransacaoBruta,
} from "@/lib/importar/csv";
import { faturaDeExemploCsv } from "@/lib/importar/exemplo-fatura";
import {
  janelaDeDuplicados,
  montarPreviaDeImportacao,
  novosLancamentosDaImportacao,
  resumirSelecaoDeImportacao,
  type ItemDaPrevia,
} from "@/lib/importar/importar";
import {
  listarMapeamentosSalvos,
  removerMapeamentoDoBanco,
  salvarMapeamentoDoBanco,
  type MapeamentoSalvo,
} from "@/lib/importar/mapeamentos";
import { ehArquivoOfx, parsearOfx } from "@/lib/importar/ofx";
import { hojeEmSaoPaulo, somarDias } from "@/lib/lancamento-rapido/datas";
import { MODO } from "@/lib/modo";

interface Dados {
  eu: Membro;
  membros: Membro[];
  categorias: Categoria[];
  contas: Conta[];
  regras: Regra[];
}

type Estado =
  | { tipo: "carregando" }
  | { tipo: "pronto"; dados: Dados }
  | { tipo: "sem-familia" }
  | { tipo: "falhou"; mensagem: string };

type ArquivoCarregado =
  | { formato: "csv"; nome: string; tabela: TabelaCsv }
  | { formato: "ofx"; nome: string; nomeBanco: string | null; transacoes: TransacaoBruta[]; ignoradas: number };

async function buscarDados(): Promise<Dados> {
  const repo = await obterRepositorio();
  const [eu, membros, categorias, contas, regras] = await Promise.all([
    repo.euMesmo(),
    repo.membros(),
    repo.categorias(),
    repo.contas(),
    repo.regras(),
  ]);
  return { eu, membros, categorias, contas, regras };
}

function estadoDoErro(erro: unknown): Estado {
  return semFamilia(erro) ? { tipo: "sem-familia" } : { tipo: "falhou", mensagem: mensagemDoErro(erro) };
}

function armazenamentoLocal() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Importar extrato bancário ou fatura de cartão (CSV ou OFX) com prévia e detecção de duplicados. */
export function Importar() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [arquivo, setArquivo] = useState<ArquivoCarregado | null>(null);
  const [mapeamento, setMapeamento] = useState<MapeamentoCsv>({ data: 0, descricao: 1, valor: 2, sinal: "extrato" });
  const [mapeamentosSalvos, setMapeamentosSalvos] = useState<MapeamentoSalvo[]>([]);
  const [nomeBanco, setNomeBanco] = useState("");
  const [avisoMapeamento, setAvisoMapeamento] = useState<string | null>(null);

  const [contaId, setContaId] = useState<string>("");
  const [pagoPor, setPagoPor] = useState<string>("");
  const [itens, setItens] = useState<ItemDaPrevia[]>([]);
  const [ignoradas, setIgnoradas] = useState(0);
  const [erroArquivo, setErroArquivo] = useState<string | null>(null);
  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  const [importando, setImportando] = useState(false);
  const [importados, setImportados] = useState<number | null>(null);

  const idArquivo = useId();
  const idSinal = useId();

  const recarregar = useCallback(async () => {
    try {
      const dados = await buscarDados();
      setEstado({ tipo: "pronto", dados });
      setPagoPor(dados.eu.id);
    } catch (erro) {
      setEstado(estadoDoErro(erro));
    }
  }, []);

  useEffect(() => {
    let ativo = true;
    buscarDados().then(
      (dados) => {
        if (!ativo) return;
        setMapeamentosSalvos(listarMapeamentosSalvos(armazenamentoLocal()));
        setEstado({ tipo: "pronto", dados });
        setPagoPor(dados.eu.id);
      },
      (erro: unknown) => {
        if (ativo) setEstado(estadoDoErro(erro));
      },
    );
    return () => {
      ativo = false;
    };
  }, []);

  const atualizarPrevia = useCallback(
    async (transacoes: TransacaoBruta[], totalIgnoradas: number, dados: Dados) => {
      setCarregandoPrevia(true);
      setErroArquivo(null);
      setImportados(null);
      try {
        const janela = janelaDeDuplicados(transacoes);
        const repo = await obterRepositorio();
        const existentes = janela ? await repo.lancamentosEntre(janela.inicio, janela.fim) : [];
        const previa = montarPreviaDeImportacao(transacoes, existentes, {
          categorias: dados.categorias,
          contas: dados.contas,
          regras: dados.regras,
        });
        setItens(previa);
        setIgnoradas(totalIgnoradas);
      } catch (falha) {
        setErroArquivo(mensagemDoErro(falha));
        setItens([]);
      } finally {
        setCarregandoPrevia(false);
      }
    },
    [],
  );

  async function abrirConteudo(conteudo: string, nome: string, dados: Dados) {
    setErroArquivo(null);
    setAvisoMapeamento(null);
    setImportados(null);

    if (ehArquivoOfx(conteudo, nome)) {
      const res = parsearOfx(conteudo);
      if (res.transacoes.length === 0) {
        setErroArquivo("Não encontrei lançamentos válidos nesse arquivo OFX.");
        setArquivo(null);
        setItens([]);
        return;
      }
      setArquivo({
        formato: "ofx",
        nome,
        nomeBanco: res.nomeBanco,
        transacoes: res.transacoes,
        ignoradas: res.ignoradas,
      });
      await atualizarPrevia(res.transacoes, res.ignoradas, dados);
      return;
    }

    const tabela = parsearCsv(conteudo);
    if (tabela.cabecalhos.length < 3 || tabela.linhas.length === 0) {
      setErroArquivo("O CSV precisa ter cabeçalho e pelo menos três colunas (data, descrição e valor).");
      setArquivo(null);
      setItens([]);
      return;
    }

    const sugerido = sugerirMapeamentoCsv(tabela.cabecalhos);
    setArquivo({ formato: "csv", nome, tabela });
    setMapeamento(sugerido);

    // Se parece fatura de cartão e ainda não há conta escolhida, sugere o primeiro cartão
    if (sugerido.sinal === "fatura" && !contaId) {
      const cartao = dados.contas.find((c) => c.tipo === "cartao");
      if (cartao) setContaId(cartao.id);
    }

    const { transacoes, ignoradas: totalIgnoradas } = extrairTransacoesCsv(tabela, sugerido);
    await atualizarPrevia(transacoes, totalIgnoradas, dados);
  }

  async function aoEscolherArquivo(evento: React.ChangeEvent<HTMLInputElement>, dados: Dados) {
    const file = evento.target.files?.[0];
    if (!file) return;
    const conteudo = await file.text();
    await abrirConteudo(conteudo, file.name, dados);
    evento.target.value = "";
  }

  async function testarComFaturaDeExemplo(dados: Dados) {
    const hoje = hojeEmSaoPaulo();
    const repo = await obterRepositorio();
    const recentes = await repo.lancamentosEntre(somarDias(hoje, -30), hoje);
    const csv = faturaDeExemploCsv(hoje, recentes);
    await abrirConteudo(csv, "fatura-exemplo.csv", dados);
  }

  async function mudarMapeamento(proximo: MapeamentoCsv, dados: Dados) {
    setMapeamento(proximo);
    setAvisoMapeamento(null);
    if (!arquivo || arquivo.formato !== "csv") return;
    const { transacoes, ignoradas: totalIgnoradas } = extrairTransacoesCsv(arquivo.tabela, proximo);
    await atualizarPrevia(transacoes, totalIgnoradas, dados);
  }

  function salvarBanco() {
    const limpo = nomeBanco.trim();
    if (!limpo) return;
    const lista = salvarMapeamentoDoBanco(armazenamentoLocal(), limpo, mapeamento);
    setMapeamentosSalvos(lista);
    setNomeBanco("");
    setAvisoMapeamento(`Mapeamento de "${limpo}" salvo neste navegador.`);
  }

  function removerBanco(banco: string) {
    setMapeamentosSalvos(removerMapeamentoDoBanco(armazenamentoLocal(), banco));
  }

  async function confirmarImportacao(dados: Dados) {
    const conta = dados.contas.find((c) => c.id === contaId) ?? null;
    const novos = novosLancamentosDaImportacao(itens, {
      contaId: conta ? conta.id : null,
      contaEhCartao: conta?.tipo === "cartao",
      pagoPor: pagoPor || null,
    });
    if (novos.length === 0) return;

    setImportando(true);
    setErroArquivo(null);
    try {
      const repo = await obterRepositorio();
      for (const novo of novos) {
        await repo.criarLancamento(novo);
      }
      setImportados(novos.length);
      setArquivo(null);
      setItens([]);
    } catch (falha) {
      setErroArquivo(mensagemDoErro(falha));
    } finally {
      setImportando(false);
    }
  }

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

  const { dados } = estado;
  const hoje = hojeEmSaoPaulo();
  const duplicados = itens.filter((i) => i.duplicadoDe !== null).length;
  const selecionados = itens.filter((i) => i.selecionado).length;
  const resumo = resumirSelecaoDeImportacao(itens);

  return (
    <div className="flex flex-col gap-6">
      <p className="-mt-3 text-zinc-600 dark:text-zinc-400">
        Suba um extrato ou fatura em <strong className="font-medium text-zinc-900 dark:text-zinc-100">CSV</strong> ou{" "}
        <strong className="font-medium text-zinc-900 dark:text-zinc-100">OFX</strong>. O arquivo é lido só no seu
        navegador, com prévia, categorias sugeridas e aviso de possíveis duplicados.
      </p>

      {importados !== null && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
        >
          <p className="font-medium">
            {importados === 1 ? "1 lançamento importado." : `${importados} lançamentos importados.`}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="font-medium text-emerald-800 underline dark:text-emerald-300">
              Ver no mês →
            </Link>
            <button
              type="button"
              className="cursor-pointer text-xs text-zinc-600 hover:underline dark:text-zinc-400"
              onClick={() => setImportados(null)}
            >
              Fechar aviso
            </button>
          </div>
        </div>
      )}

      <section aria-labelledby="titulo-arquivo" className={`${cartao} flex flex-col gap-4`}>
        <div>
          <h2 id="titulo-arquivo" className="font-medium">
            Escolher arquivo
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Aceita CSV (Nubank, Inter, Itaú, planilhas) e OFX (bancos brasileiros).
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={idArquivo} className="sr-only">
            Arquivo CSV ou OFX
          </label>
          <input
            id={idArquivo}
            type="file"
            accept=".csv,.ofx,.qfx,text/csv,application/x-ofx"
            onChange={(evento) => void aoEscolherArquivo(evento, dados)}
            className="block w-full cursor-pointer text-sm text-zinc-600 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-zinc-900 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-zinc-700 dark:text-zinc-400 dark:file:bg-zinc-100 dark:file:text-zinc-900 dark:hover:file:bg-zinc-300"
          />
          {arquivo && (
            <p className="text-xs text-zinc-500">
              Arquivo aberto: <strong className="font-medium text-zinc-700 dark:text-zinc-300">{arquivo.nome}</strong>
              {arquivo.formato === "ofx" && arquivo.nomeBanco ? ` · ${arquivo.nomeBanco}` : ""}
            </p>
          )}
        </div>

        {MODO === "demo" && (
          <button
            type="button"
            className={`${botaoDiscreto} w-fit border border-zinc-200 dark:border-zinc-800`}
            onClick={() => void testarComFaturaDeExemplo(dados)}
          >
            Testar com fatura de exemplo
          </button>
        )}

        {erroArquivo && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {erroArquivo}
          </p>
        )}
      </section>

      {arquivo?.formato === "csv" && (
        <section aria-labelledby="titulo-colunas" className={`${cartao} flex flex-col gap-4`}>
          <div>
            <h2 id="titulo-colunas" className="font-medium">
              Colunas do CSV
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Confira qual coluna é cada campo e salve o perfil do banco para as próximas importações.
            </p>
          </div>

          {mapeamentosSalvos.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-zinc-500">Mapeamentos salvos</p>
              <div className="flex flex-wrap gap-1.5">
                {mapeamentosSalvos.map((salvo) => (
                  <div
                    key={salvo.banco}
                    className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <button
                      type="button"
                      className="cursor-pointer px-2.5 py-1 font-medium hover:underline"
                      onClick={() => {
                        const max = arquivo.tabela.cabecalhos.length - 1;
                        void mudarMapeamento(
                          {
                            data: Math.min(salvo.mapeamento.data, max),
                            descricao: Math.min(salvo.mapeamento.descricao, max),
                            valor: Math.min(salvo.mapeamento.valor, max),
                            sinal: salvo.mapeamento.sinal,
                          },
                          dados,
                        );
                      }}
                    >
                      {salvo.banco}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover mapeamento ${salvo.banco}`}
                      className="cursor-pointer pr-2 text-zinc-400 hover:text-red-600"
                      onClick={() => removerBanco(salvo.banco)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                ["data", "Coluna da data"],
                ["descricao", "Coluna da descrição"],
                ["valor", "Coluna do valor"],
              ] as const
            ).map(([chave, rotulo]) => (
              <label key={chave} className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                {rotulo}
                <select
                  value={mapeamento[chave]}
                  onChange={(e) => void mudarMapeamento({ ...mapeamento, [chave]: Number(e.target.value) }, dados)}
                  className={`${campo} text-sm text-zinc-900 dark:text-zinc-100`}
                >
                  {arquivo.tabela.cabecalhos.map((col, indice) => (
                    <option key={`${indice}-${col}`} value={indice}>
                      {col || `Coluna ${indice + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          <fieldset>
            <legend className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">Sinal do valor</legend>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-300 p-1 text-xs dark:border-zinc-700">
              {(
                [
                  ["extrato", "Extrato (− gasto)"],
                  ["fatura", "Fatura (+ gasto)"],
                ] as [ConvencaoDeSinal, string][]
              ).map(([valorSinal, textoSinal]) => (
                <label key={valorSinal}>
                  <input
                    type="radio"
                    name={idSinal}
                    className="peer sr-only"
                    checked={mapeamento.sinal === valorSinal}
                    onChange={() => void mudarMapeamento({ ...mapeamento, sinal: valorSinal }, dados)}
                  />
                  <span className="flex cursor-pointer items-center justify-center rounded-md px-2 py-1.5 font-medium text-zinc-600 peer-checked:bg-zinc-900 peer-checked:text-white dark:text-zinc-400 dark:peer-checked:bg-zinc-100 dark:peer-checked:text-zinc-900">
                    {textoSinal}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              salvarBanco();
            }}
          >
            <input
              type="text"
              value={nomeBanco}
              onChange={(e) => setNomeBanco(e.target.value)}
              aria-label="Nome do banco para salvar o mapeamento"
              placeholder="Salvar para banco (ex.: Nubank fatura)"
              className={`${campo} text-sm`}
            />
            <button type="submit" disabled={!nomeBanco.trim()} className={`${botaoDiscreto} shrink-0 border border-zinc-300 dark:border-zinc-700`}>
              Salvar
            </button>
          </form>
          {avisoMapeamento && (
            <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
              {avisoMapeamento}
            </p>
          )}
        </section>
      )}

      {arquivo && (
        <section aria-labelledby="titulo-destino" className={`${cartao} flex flex-col gap-3`}>
          <h2 id="titulo-destino" className="font-medium">
            Para onde vão os lançamentos
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Conta ou cartão
              <select
                value={contaId}
                onChange={(e) => setContaId(e.target.value)}
                className={`${campo} text-sm text-zinc-900 dark:text-zinc-100`}
              >
                <option value="">Sem conta</option>
                {dados.contas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Quem pagou
              <select
                value={pagoPor}
                onChange={(e) => setPagoPor(e.target.value)}
                className={`${campo} text-sm text-zinc-900 dark:text-zinc-100`}
              >
                <option value="">Ninguém em especial</option>
                {dados.membros.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.apelido}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      )}

      {carregandoPrevia && <p className="text-sm text-zinc-500">Montando prévia e conferindo duplicados…</p>}

      {!carregandoPrevia && arquivo && itens.length === 0 && (
        <p className={aviso}>
          Nenhum lançamento válido foi encontrado com essas colunas. Confira o mapeamento acima.
        </p>
      )}

      {!carregandoPrevia && itens.length > 0 && (
        <section aria-labelledby="titulo-previa" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 id="titulo-previa" className="text-base font-medium">
                Prévia da importação
              </h2>
              <p className="text-xs text-zinc-500">
                {itens.length} {itens.length === 1 ? "encontrado" : "encontrados"} · {selecionados} para importar
                {duplicados > 0
                  ? ` · ${duplicados} ${duplicados === 1 ? "possível duplicado" : "possíveis duplicados"}`
                  : ""}
                {ignoradas > 0 ? ` · ${ignoradas} ignoradas` : ""}
              </p>
            </div>
            <div className="flex gap-1">
              <button
                type="button"
                className="cursor-pointer rounded-md px-2 py-1 text-xs text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                onClick={() => setItens((atuais) => atuais.map((i) => ({ ...i, selecionado: i.duplicadoDe === null })))}
              >
                Só novos
              </button>
              <button
                type="button"
                className="cursor-pointer rounded-md px-2 py-1 text-xs text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                onClick={() => setItens((atuais) => atuais.map((i) => ({ ...i, selecionado: false })))}
              >
                Desmarcar
              </button>
            </div>
          </div>

          <ul className={cartaoLista}>
            {itens.map((item) => {
              const categoriasDoTipo = dados.categorias.filter((c) => c.tipo === item.tipo);
              return (
                <li
                  key={item.id}
                  className={`flex flex-col gap-2 px-4 py-3 ${!item.selecionado ? "opacity-65" : ""}`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={item.selecionado}
                      aria-label={`Importar ${item.descricao}`}
                      onChange={(e) =>
                        setItens((atuais) =>
                          atuais.map((x) => (x.id === item.id ? { ...x, selecionado: e.target.checked } : x)),
                        )
                      }
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-zinc-900 dark:accent-zinc-100"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate font-medium">{item.descricao}</p>
                        <span
                          className={`shrink-0 text-sm font-medium tabular-nums ${
                            item.tipo === "receita" ? "text-emerald-700 dark:text-emerald-400" : ""
                          }`}
                        >
                          {item.tipo === "receita" ? "+" : ""}
                          {formatarReais(item.valorCentavos)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                        <span>{nomeDoDia(item.data, hoje)}</span>
                        <span>·</span>
                        <select
                          aria-label={`Categoria de ${item.descricao}`}
                          value={item.categoriaId}
                          onChange={(e) =>
                            setItens((atuais) =>
                              atuais.map((x) => (x.id === item.id ? { ...x, categoriaId: e.target.value } : x)),
                            )
                          }
                          className="rounded-md border border-zinc-200 bg-transparent px-2 py-0.5 text-xs text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
                        >
                          {categoriasDoTipo.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nome}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {item.duplicadoDe && (
                    <p className="ml-7 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                      Possível duplicado — já existe <strong>{item.duplicadoDe.descricao}</strong> (
                      {nomeDoDia(item.duplicadoDe.data, hoje)} · {formatarReais(item.duplicadoDe.valorCentavos)}).
                      Desmarcado; marque se quiser importar mesmo assim.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>

          <div className={`${cartao} flex flex-col gap-3`}>
            <div className="flex flex-col gap-1 text-sm">
              {resumo.despesasCentavos > 0 && (
                <div className="flex items-baseline justify-between">
                  <span className="text-zinc-600 dark:text-zinc-400">Gastos a importar</span>
                  <span className="font-semibold tabular-nums">{formatarReais(resumo.despesasCentavos)}</span>
                </div>
              )}
              {resumo.receitasCentavos > 0 && (
                <div className="flex items-baseline justify-between">
                  <span className="text-zinc-600 dark:text-zinc-400">Receitas a importar</span>
                  <span className="font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                    +{formatarReais(resumo.receitasCentavos)}
                  </span>
                </div>
              )}
              {selecionados === 0 && <p className="text-zinc-500">Nenhum lançamento marcado para importar.</p>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={importando || selecionados === 0}
                onClick={() => void confirmarImportacao(dados)}
                className={botaoPrincipal}
              >
                {importando
                  ? "Importando…"
                  : selecionados === 1
                    ? "Importar 1 lançamento"
                    : `Importar ${selecionados} lançamentos`}
              </button>
              <button
                type="button"
                disabled={importando}
                onClick={() => {
                  setArquivo(null);
                  setItens([]);
                }}
                className={botaoPerigo}
              >
                Cancelar
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
