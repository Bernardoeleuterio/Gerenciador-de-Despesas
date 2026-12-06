"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { botaoDiscreto } from "@/componentes/estilos";
import type { Categoria, Lancamento, Membro } from "@/lib/dados";
import { formatarReais, nomeDoMes } from "@/lib/formato";
import type { ProjecaoSimples } from "@/lib/previsao";
import { resumir, type Resumo } from "@/lib/resumo";

/** Quantas categorias aparecem antes de "Mais N categorias". */
const CATEGORIAS_DE_CARA = 3;

interface Linha {
  chave: string;
  nome: string;
  icone?: string | null;
  centavos: number;
}

const PORCENTAGEM = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });

function parteDoMes(centavos: number, total: number): string {
  const parte = centavos / total;
  return parte < 0.005 ? "menos de 1% do gasto do mês" : `${PORCENTAGEM.format(parte)} do gasto do mês`;
}

/**
 * O mês em números: o total gasto, o saldo (quando há receita) e, embaixo, o
 * gasto por categoria e por pessoa. Tudo sai do resumir(), na hora, a partir
 * dos lançamentos do mês. `entre` vai entre o saldo e o gasto por categoria:
 * é onde ficam as contas do mês, para o lembrete aparecer sem rolar a tela.
 */
export function ResumoDoMes(props: {
  lancamentos: Lancamento[];
  categorias: Categoria[];
  membros: Membro[];
  previsao?: ProjecaoSimples | null;
  entre?: ReactNode;
}) {
  const { lancamentos, categorias, membros, previsao, entre } = props;
  const [todas, setTodas] = useState(false);

  const resumo = resumir(lancamentos);
  const total = resumo.despesasCentavos;
  // Sem nenhuma receita, o saldo seria só o gasto com sinal trocado: no lugar
  // dele, a tela ensina a lançar o que entrou
  const temReceita = resumo.receitasCentavos > 0 || resumo.receitasPrevistasCentavos > 0;
  const categoria = new Map(categorias.map((item) => [item.id, item]));
  const membro = new Map(membros.map((item) => [item.id, item]));

  const porCategoria: Linha[] = resumo.porCategoria.map(({ categoriaId, totalCentavos }) => ({
    chave: categoriaId,
    nome: categoria.get(categoriaId)?.nome ?? "Sem categoria",
    icone: categoria.get(categoriaId)?.icone ?? "📦",
    centavos: totalCentavos,
  }));
  const porPessoa: Linha[] = resumo.porPessoa.map(({ membroId, totalCentavos }) => ({
    chave: membroId ?? "ninguem",
    nome: membroId === null ? "Ninguém em especial" : (membro.get(membroId)?.apelido ?? "Quem saiu da família"),
    centavos: totalCentavos,
  }));
  const escondidas = porCategoria.length - CATEGORIAS_DE_CARA;

  return (
    <>
      <section aria-labelledby="gasto-no-mes" className="flex flex-col gap-7">
        <div>
          <h2 id="gasto-no-mes" className="text-sm text-zinc-500">
            Gasto no mês
          </h2>
          <p className="mt-1 text-[clamp(2.5rem,12vw,3rem)] leading-none font-semibold tracking-tight">
            {formatarReais(total)}
          </p>
          {previsao && (
            <p className="mt-2.5 text-sm text-zinc-600 dark:text-zinc-400">
              No ritmo atual, {nomeDoMes(previsao.mes).split(" ")[0]} fecha em{" "}
              <strong className="font-medium text-zinc-900 tabular-nums dark:text-zinc-100">
                {formatarReais(previsao.totalProjetadoCentavos)}
              </strong>
              .{" "}
              <Link href="/relatorios#previsao" className="underline hover:text-zinc-900 dark:hover:text-zinc-100">
                Ver precisão
              </Link>
            </p>
          )}
          {!temReceita && total > 0 && (
            <p className="mt-3 text-sm text-zinc-500">
              Lance o que entrou no mês, como{" "}
              <span className="font-medium whitespace-nowrap text-zinc-700 dark:text-zinc-300">+3500 salário</span>, e o
              saldo aparece aqui.
            </p>
          )}
        </div>

        {temReceita && <SaldoDoMes resumo={resumo} />}
      </section>

      {entre}

      {total > 0 && (
        <div className="flex flex-col gap-7">
          <Barras
            titulo="Por categoria"
            linhas={todas ? porCategoria : porCategoria.slice(0, CATEGORIAS_DE_CARA)}
            total={total}
          >
            {escondidas > 0 && (
              <button
                type="button"
                className={`${botaoDiscreto} -ml-3 self-start`}
                aria-expanded={todas}
                onClick={() => setTodas(!todas)}
              >
                {todas ? "Mostrar menos" : escondidas === 1 ? "Mais 1 categoria" : `Mais ${escondidas} categorias`}
              </button>
            )}
          </Barras>

          {membros.length > 1 && <Barras titulo="Por pessoa" linhas={porPessoa} total={total} />}
        </div>
      )}
    </>
  );
}

/**
 * O saldo como uma conta de recibo: entrou, gastou e o que sobrou (ou faltou).
 * É o realizado. O previsto (uma conta fixa ainda não paga, um salário que
 * ainda não caiu) vem embaixo, à parte, só quando existe.
 */
function SaldoDoMes({ resumo }: { resumo: Resumo }) {
  const previsto = resumo.receitasPrevistasCentavos > 0 || resumo.despesasPrevistasCentavos > 0;
  const sobra = (centavos: number) => (centavos < 0 ? "Faltou" : "Sobrou");

  return (
    <div role="group" aria-labelledby="saldo-do-mes" className="flex flex-col gap-2">
      <h3 id="saldo-do-mes" className="text-sm font-medium text-zinc-500">
        Saldo do mês
      </h3>
      <dl className="flex flex-col gap-1.5">
        <LinhaDoSaldo nome="Entrou" centavos={resumo.receitasCentavos} entrada />
        <LinhaDoSaldo nome="Gastou" centavos={resumo.despesasCentavos} />
        <LinhaDoSaldo nome={sobra(resumo.saldoCentavos)} centavos={Math.abs(resumo.saldoCentavos)} resultado />
        {previsto && resumo.receitasPrevistasCentavos > 0 && (
          <LinhaDoSaldo nome="Ainda a receber" centavos={resumo.receitasPrevistasCentavos} />
        )}
        {previsto && resumo.despesasPrevistasCentavos > 0 && (
          <LinhaDoSaldo nome="Ainda a pagar" centavos={resumo.despesasPrevistasCentavos} />
        )}
        {/* Não é a previsão do mês: só as contas fixas entram, o dia a dia não */}
        {previsto && (
          <LinhaDoSaldo
            nome={`Com o previsto, ${resumo.saldoPrevistoCentavos < 0 ? "falta" : "sobra"}`}
            centavos={Math.abs(resumo.saldoPrevistoCentavos)}
            resultado
          />
        )}
      </dl>
    </div>
  );
}

/** Uma linha da conta: o nome à esquerda, o valor à direita; o resultado vem depois de um traço. */
function LinhaDoSaldo(props: { nome: string; centavos: number; entrada?: boolean; resultado?: boolean }) {
  const { nome, centavos, entrada, resultado } = props;
  return (
    <div
      className={`flex items-baseline justify-between gap-3 ${
        resultado ? "mt-1 border-t border-zinc-200 pt-2 font-semibold dark:border-zinc-800" : ""
      }`}
    >
      <dt className={resultado ? "" : "text-zinc-600 dark:text-zinc-400"}>{nome}</dt>
      <dd
        className={`shrink-0 tabular-nums ${resultado ? "" : "font-medium"} ${
          entrada ? "text-emerald-700 dark:text-emerald-400" : ""
        }`}
      >
        {formatarReais(centavos)}
      </dd>
    </div>
  );
}

/**
 * Uma lista com barra: nome e valor escritos, e a barra embaixo, do tamanho
 * do valor perto do maior da lista. A barra só ilustra: o número está escrito.
 */
function Barras(props: { titulo: string; linhas: Linha[]; total: number; children?: ReactNode }) {
  const { titulo, linhas, total, children } = props;
  const maior = Math.max(...linhas.map((linha) => linha.centavos));
  const id = `barras-${titulo.toLowerCase().replaceAll(" ", "-")}`;

  return (
    <div className="flex flex-col gap-2">
      <h3 id={id} className="text-sm font-medium text-zinc-500">
        {titulo}
      </h3>
      <ul aria-labelledby={id} className="flex flex-col gap-3">
        {linhas.map((linha) => (
          <li key={linha.chave}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">
                {linha.icone && (
                  <span aria-hidden className="mr-2">
                    {linha.icone}
                  </span>
                )}
                {linha.nome}
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {formatarReais(linha.centavos)}
                <span className="sr-only">, {parteDoMes(linha.centavos, total)}</span>
              </span>
            </div>
            {/* Uma cor só, sem significado de bom ou ruim: o verde, o âmbar e o
                vermelho ficam para o orçamento */}
            <div
              aria-hidden
              className="mt-1.5 h-2 rounded-r-[4px] bg-[#257de0] dark:bg-[#338ced]"
              style={{ width: `max(4px, ${(linha.centavos / maior) * 100}%)` }}
            />
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}
