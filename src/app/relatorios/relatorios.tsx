"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AvisoSemFamilia } from "@/componentes/aviso-sem-familia";
import { baixarArquivo } from "@/componentes/baixar";
import { mensagemDoErro, semFamilia } from "@/componentes/erros";
import { botaoDiscreto } from "@/componentes/estilos";
import { SetaDoMes } from "@/componentes/seta-do-mes";
import {
  obterRepositorio,
  type Categoria,
  type Conta,
  type Familia,
  type Lancamento,
  type Membro,
  type Recorrencia,
} from "@/lib/dados";
import { TODO_O_PERIODO, lancamentosEmCsv, nomeDoCsv } from "@/lib/exportar";
import { comMaiuscula, formatarReais, nomeDoMes } from "@/lib/formato";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido";
import { diasNoMes, mesAnterior, mesDe, mesSeguinte } from "@/lib/meses";
import { fraseDaVariacao, mesesDaEvolucao, periodoDoRelatorio } from "@/lib/relatorios";
import { agruparPorSemana, gastoPorMes, resumir } from "@/lib/resumo";
import { AmostraListrada, BarrasDoRelatorio, type LinhaDoRelatorio } from "./barras-do-relatorio";
import { GraficoDaEvolucao, TabelaDaEvolucao } from "./grafico-da-evolucao";
import { PrevisaoNosRelatorios } from "./previsao-nos-relatorios";
import { Semanas } from "./semanas";

interface Dados {
  hoje: string;
  familia: Familia;
  categorias: Categoria[];
  membros: Membro[];
  contas: Conta[];
  recorrencias: Recorrencia[];
  /** O mês na tela, `AAAA-MM`. */
  mes: string;
  /** Os lançamentos do período do relatório: a evolução, o mês e o anterior. */
  lancamentos: Lancamento[];
}

type Estado =
  | { tipo: "carregando" }
  | { tipo: "pronto"; dados: Dados }
  | { tipo: "sem-familia" }
  | { tipo: "falhou"; mensagem: string };

async function lancamentosDoRelatorio(mes: string, hoje: string): Promise<Lancamento[]> {
  const periodo = periodoDoRelatorio(mes, mesDe(hoje));
  return (await obterRepositorio()).lancamentosEntre(periodo.buscarDe, periodo.buscarAte);
}

/**
 * O mês pedido no endereço — `/relatorios?mes=2026-11`, que é para onde o
 * resumo do dia 1 leva. Sem pedido (ou com um mês que não existe), o de hoje.
 */
function mesValido(pedido: string | null): string | null {
  return pedido !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(pedido) ? pedido : null;
}

async function buscarDados(pedido: string | null): Promise<Dados> {
  const repo = await obterRepositorio();
  const hoje = hojeEmSaoPaulo();
  const mes = pedido ?? mesDe(hoje);
  const [familia, categorias, membros, contas, recorrencias, lancamentos] = await Promise.all([
    repo.familia(),
    repo.categorias(),
    repo.membros(),
    repo.contas(),
    repo.recorrencias(),
    lancamentosDoRelatorio(mes, hoje),
  ]);
  return { hoje, familia, categorias, membros, contas, recorrencias, mes, lancamentos };
}

function estadoDoErro(erro: unknown): Estado {
  return semFamilia(erro) ? { tipo: "sem-familia" } : { tipo: "falhou", mensagem: mensagemDoErro(erro) };
}

/** "dezembro de 2026" → "dezembro": dentro de uma frase, o ano é o do mês na tela. */
function soOMes(mes: string): string {
  return nomeDoMes(mes).split(" ")[0];
}

const ICONE_DA_CONTA: Record<Conta["tipo"], string> = { cartao: "💳", conta: "🏦", dinheiro: "💵" };

/**
 * O mês em gráficos: o gasto e a comparação com o mês anterior, a evolução de
 * 6 a 12 meses, o gasto por categoria, por semana, por pessoa e por conta. Os
 * números saem do resumo.ts — os mesmos da tela do mês.
 */
export function TelaDosRelatorios() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [buscando, setBuscando] = useState(false);
  const [falhaAoBuscar, setFalhaAoBuscar] = useState<string | null>(null);
  const [baixando, setBaixando] = useState(false);
  const [falhaAoBaixar, setFalhaAoBaixar] = useState<string | null>(null);
  // O mês pedido vale ao abrir, e só: depois ele sai do endereço
  const parametros = useSearchParams();
  const [pedido] = useState(() => mesValido(parametros.get("mes")));

  useEffect(() => {
    let ativo = true;
    // O pedido vale uma vez: sai do endereço, e recarregar volta ao mês de hoje
    if (pedido !== null) window.history.replaceState(null, "", window.location.pathname);
    buscarDados(pedido).then(
      (dados) => ativo && setEstado({ tipo: "pronto", dados }),
      (erro: unknown) => ativo && setEstado(estadoDoErro(erro)),
    );
    return () => {
      ativo = false;
    };
  }, [pedido]);

  if (estado.tipo === "carregando") return <p className="text-sm text-zinc-500">Carregando…</p>;
  if (estado.tipo === "sem-familia") return <AvisoSemFamilia />;
  if (estado.tipo === "falhou") {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p role="alert">{estado.mensagem}</p>
        <button
          type="button"
          className={`${botaoDiscreto} w-fit`}
          onClick={() => {
            setEstado({ tipo: "carregando" });
            buscarDados(null).then(
              (dados) => setEstado({ tipo: "pronto", dados }),
              (erro: unknown) => setEstado(estadoDoErro(erro)),
            );
          }}
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  const { dados } = estado;
  const { hoje, mes, lancamentos } = dados;
  const mesDeHoje = mesDe(hoje);

  async function irParaMes(novo: string) {
    if (novo === mes) return;
    setBuscando(true);
    setFalhaAoBuscar(null);
    try {
      const doPeriodo = await lancamentosDoRelatorio(novo, hoje);
      setEstado({ tipo: "pronto", dados: { ...dados, mes: novo, lancamentos: doPeriodo } });
    } catch (erro) {
      setFalhaAoBuscar(mensagemDoErro(erro));
    } finally {
      setBuscando(false);
    }
  }

  /** O mês em CSV: o que já está na tela, sem buscar nada. */
  function baixarOMes(doMes: Lancamento[]) {
    baixarArquivo(nomeDoCsv({ mes }), lancamentosEmCsv(doMes, dados));
  }

  /** Tudo em CSV: busca todos os lançamentos da família. */
  async function baixarTudo() {
    setBaixando(true);
    setFalhaAoBaixar(null);
    try {
      const todos = await (await obterRepositorio()).lancamentosEntre(TODO_O_PERIODO.de, TODO_O_PERIODO.ate);
      baixarArquivo(nomeDoCsv({ tudoAte: hoje }), lancamentosEmCsv(todos, dados));
    } catch (erro) {
      setFalhaAoBaixar(mensagemDoErro(erro));
    } finally {
      setBaixando(false);
    }
  }

  // Tudo sai do resumo.ts, a partir dos lançamentos: os mesmos números da tela do mês
  const anterior = mesAnterior(mes);
  const doMes = lancamentos.filter((lancamento) => mesDe(lancamento.data) === mes);
  const doAnterior = lancamentos.filter((lancamento) => mesDe(lancamento.data) === anterior);
  const resumo = resumir(doMes);
  const total = resumo.despesasCentavos;
  // O que já está no mês com data depois de hoje (como as parcelas que vêm):
  // conta no gasto, como na tela do mês, mas fica listrado nas barras
  const adiante = lancamentos.filter((lancamento) => lancamento.data > hoje);
  const depoisDeHoje = resumir(doMes.filter((lancamento) => lancamento.data > hoje));
  const mesesDaJanela = mesesDaEvolucao(lancamentos, periodoDoRelatorio(mes, mesDeHoje).fimDaEvolucao);
  const adianteNoMes = new Map(gastoPorMes(adiante, mesesDaJanela).map((item) => [item.mes, item.despesasCentavos]));
  const evolucao = gastoPorMes(lancamentos, mesesDaJanela).map((item) => ({
    ...item,
    depoisDeHojeCentavos: adianteNoMes.get(item.mes) ?? 0,
  }));
  const semanas = agruparPorSemana(lancamentos, mes, hoje);

  const categoria = new Map(dados.categorias.map((item) => [item.id, item]));
  const membro = new Map(dados.membros.map((item) => [item.id, item]));
  const conta = new Map(dados.contas.map((item) => [item.id, item]));

  // A comparação com o mês anterior. No mês que ainda não acabou, os dois
  // lados vão até o mesmo dia — senão todo começo de mês pareceria econômico.
  // Um mês que ainda não começou não se compara: só tem o que já tem data nele
  const futuro = mes > mesDeHoje;
  const comparaComOAnterior = doAnterior.length > 0 && !futuro;
  const parcial = mes === mesDeHoje;
  const diaDeCorte = parcial ? Math.min(Number(hoje.slice(8, 10)), diasNoMes(anterior)) : diasNoMes(anterior);
  const contra = parcial ? `até o dia ${diaDeCorte} de ${soOMes(anterior)}` : `em ${soOMes(anterior)}`;
  const agora = resumir(doMes.filter((lancamento) => !parcial || lancamento.data <= hoje));
  const antes = resumir(doAnterior.filter((lancamento) => Number(lancamento.data.slice(8, 10)) <= diaDeCorte));

  // Por categoria: as do mês (o mesmo valor da tela do mês) e as que tinham gasto no anterior
  const totalDaCategoria = (lista: typeof resumo.porCategoria) =>
    new Map(lista.map((item) => [item.categoriaId, item.totalCentavos]));
  const doMesDaCategoria = totalDaCategoria(resumo.porCategoria);
  const adianteDaCategoria = totalDaCategoria(depoisDeHoje.porCategoria);
  const agoraDaCategoria = totalDaCategoria(agora.porCategoria);
  const antesDaCategoria = totalDaCategoria(antes.porCategoria);
  const porCategoria: LinhaDoRelatorio[] = [
    ...resumo.porCategoria.map(({ categoriaId }) => categoriaId),
    ...antes.porCategoria.map(({ categoriaId }) => categoriaId).filter((categoriaId) => !doMesDaCategoria.has(categoriaId)),
  ].map((categoriaId) => ({
    chave: categoriaId,
    nome: categoria.get(categoriaId)?.nome ?? "Sem categoria",
    icone: categoria.get(categoriaId)?.icone ?? "📦",
    centavos: doMesDaCategoria.get(categoriaId) ?? 0,
    depoisDeHojeCentavos: adianteDaCategoria.get(categoriaId) ?? 0,
    comparacao: comparaComOAnterior
      ? { agoraCentavos: agoraDaCategoria.get(categoriaId) ?? 0, antesCentavos: antesDaCategoria.get(categoriaId) ?? 0 }
      : undefined,
  }));
  const adianteDaPessoa = new Map(depoisDeHoje.porPessoa.map((item) => [item.membroId, item.totalCentavos]));
  const porPessoa: LinhaDoRelatorio[] = resumo.porPessoa.map(({ membroId, totalCentavos }) => ({
    chave: membroId ?? "ninguem",
    nome: membroId === null ? "Ninguém em especial" : (membro.get(membroId)?.apelido ?? "Quem saiu da família"),
    centavos: totalCentavos,
    depoisDeHojeCentavos: adianteDaPessoa.get(membroId) ?? 0,
  }));
  const adianteDaConta = new Map(depoisDeHoje.porConta.map((item) => [item.contaId, item.totalCentavos]));
  const porConta: LinhaDoRelatorio[] = resumo.porConta.map(({ contaId, totalCentavos }) => {
    const daConta = contaId === null ? undefined : conta.get(contaId);
    return {
      chave: contaId ?? "sem-conta",
      nome: contaId === null ? "Sem conta" : (daConta?.nome ?? "Conta que saiu"),
      icone: daConta ? ICONE_DA_CONTA[daConta.tipo] : null,
      centavos: totalCentavos,
      depoisDeHojeCentavos: adianteDaConta.get(contaId) ?? 0,
    };
  });

  return (
    <div className="flex flex-col gap-8">
      <p className="-mt-3 text-zinc-600 dark:text-zinc-400">{dados.familia.nome}</p>

      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 aria-live="polite" className="text-xl font-semibold tracking-tight">
            {comMaiuscula(nomeDoMes(mes))}
          </h2>
          <div className="-mr-3 flex shrink-0 items-center">
            <SetaDoMes direcao="anterior" disabled={buscando} onClick={() => void irParaMes(mesAnterior(mes))} />
            <SetaDoMes direcao="seguinte" disabled={buscando} onClick={() => void irParaMes(mesSeguinte(mes))} />
          </div>
        </div>
        {mes !== mesDeHoje && (
          <button type="button" className={`${botaoDiscreto} -mt-3 -ml-3 self-start`} onClick={() => void irParaMes(mesDeHoje)}>
            Voltar para {soOMes(mesDeHoje)}
          </button>
        )}
        {falhaAoBuscar && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {falhaAoBuscar}
          </p>
        )}
      </div>

      <div
        aria-busy={buscando}
        className={`flex flex-col gap-10 transition-opacity motion-reduce:transition-none ${buscando ? "opacity-40" : ""}`}
      >
        <section aria-labelledby="gasto-do-relatorio">
          <h3 id="gasto-do-relatorio" className="text-sm text-zinc-500">
            Gasto em {soOMes(mes)}
          </h3>
          <p className="mt-1 text-[clamp(2.25rem,11vw,2.75rem)] leading-none font-semibold tracking-tight">
            {formatarReais(total)}
          </p>
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
            {futuro
              ? `${comMaiuscula(soOMes(mes))} ainda não chegou.`
              : comparaComOAnterior
                ? fraseDaVariacao(agora.despesasCentavos, antes.despesasCentavos, contra, parcial)
                : `Sem lançamentos em ${soOMes(anterior)} para comparar.`}
          </p>
          {depoisDeHoje.despesasCentavos > 0 && (
            <p className="mt-2 flex items-start gap-2 text-sm text-zinc-600 dark:text-zinc-400">
              <AmostraListrada className="mt-[5px]" />
              <span>
                {futuro
                  ? "Tudo aqui já tem data marcada, como as parcelas. Nas barras, fica listrado."
                  : `${formatarReais(depoisDeHoje.despesasCentavos)} disso tem data depois de hoje, como parcelas. Nas barras, é a parte listrada.`}
              </span>
            </p>
          )}
        </section>

        <section aria-labelledby="evolucao" className="flex flex-col gap-2">
          <h3 id="evolucao" className="text-sm font-medium text-zinc-500">
            Evolução do gasto
          </h3>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Os últimos {evolucao.length} meses. Toque num mês para ver os números dele.
          </p>
          <GraficoDaEvolucao meses={evolucao} selecionado={mes} mesDeHoje={mesDeHoje} onEscolher={(novo) => void irParaMes(novo)} />
          <TabelaDaEvolucao meses={evolucao} mesDeHoje={mesDeHoje} />
        </section>

        {total === 0 ? (
          <p className="text-zinc-500">Nenhum gasto em {nomeDoMes(mes)}.</p>
        ) : (
          <>
            <BarrasDoRelatorio
              id="relatorio-por-categoria"
              titulo="Por categoria"
              linhas={porCategoria}
              total={total}
              contra={comparaComOAnterior ? contra : undefined}
            >
              {comparaComOAnterior && (
                <p className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
                  <span aria-hidden className="inline-block h-3 w-0.5 shrink-0 rounded-full bg-zinc-900 dark:bg-zinc-100" />
                  A marca fina é {parcial ? `${soOMes(anterior)} até o dia ${diaDeCorte}` : soOMes(anterior)}, na mesma
                  escala.
                </p>
              )}
            </BarrasDoRelatorio>
            <Semanas semanas={semanas} categorias={dados.categorias} hoje={hoje} />
            {dados.membros.length > 1 && (
              <BarrasDoRelatorio id="relatorio-por-pessoa" titulo="Por pessoa" linhas={porPessoa} total={total} />
            )}
            <BarrasDoRelatorio id="relatorio-por-conta" titulo="Por conta ou cartão" linhas={porConta} total={total} />
          </>
        )}

        <PrevisaoNosRelatorios lancamentos={dados.lancamentos} recorrencias={dados.recorrencias} hoje={hoje} />

        <section aria-labelledby="exportar" className="flex flex-col gap-2">
          <h3 id="exportar" className="text-sm font-medium text-zinc-500">
            Exportar
          </h3>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Os lançamentos em CSV, para abrir no Excel ou no Google Planilhas — gastos e receitas, também os
            previstos.
          </p>
          <div className="-ml-3 flex flex-wrap gap-1">
            {doMes.length > 0 && (
              <button type="button" className={botaoDiscreto} onClick={() => baixarOMes(doMes)}>
                Baixar {soOMes(mes)}
              </button>
            )}
            <button type="button" className={botaoDiscreto} disabled={baixando} onClick={() => void baixarTudo()}>
              {baixando ? "Baixando…" : "Baixar tudo"}
            </button>
          </div>
          {falhaAoBaixar && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {falhaAoBaixar}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
