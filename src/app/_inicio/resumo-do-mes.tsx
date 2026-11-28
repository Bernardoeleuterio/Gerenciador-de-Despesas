"use client";

import { useState, type ReactNode } from "react";
import { botaoDiscreto } from "@/componentes/estilos";
import type { Categoria, Lancamento, Membro } from "@/lib/dados";
import { formatarReais } from "@/lib/formato";
import { resumir } from "@/lib/resumo";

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
 * O mês em números: o total gasto e, embaixo, por categoria e por pessoa.
 * Tudo sai do resumir(), na hora, a partir dos lançamentos do mês.
 */
export function ResumoDoMes(props: { lancamentos: Lancamento[]; categorias: Categoria[]; membros: Membro[] }) {
  const { lancamentos, categorias, membros } = props;
  const [todas, setTodas] = useState(false);

  const resumo = resumir(lancamentos);
  const total = resumo.despesasCentavos;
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
    <section aria-labelledby="gasto-no-mes" className="flex flex-col gap-7">
      <div>
        <h2 id="gasto-no-mes" className="text-sm text-zinc-500">
          Gasto no mês
        </h2>
        <p className="mt-1 text-[clamp(2.5rem,12vw,3rem)] leading-none font-semibold tracking-tight">
          {formatarReais(total)}
        </p>
      </div>

      {total > 0 && (
        <Barras titulo="Por categoria" linhas={todas ? porCategoria : porCategoria.slice(0, CATEGORIAS_DE_CARA)} total={total}>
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
      )}

      {total > 0 && membros.length > 1 && <Barras titulo="Por pessoa" linhas={porPessoa} total={total} />}
    </section>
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
