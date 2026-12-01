"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { mensagemDoErro } from "@/componentes/erros";
import { botaoDiscreto, botaoPerigo, botaoPrincipal, campo } from "@/componentes/estilos";
import { CATEGORIA_QUANDO_NADA_CASA } from "@/lib/dados/categorias-padrao";
import type { AlteracaoLancamento, Categoria, Conta, Lancamento, Membro, Regra, TipoLancamento } from "@/lib/dados";
import { interpretar } from "@/lib/lancamento-rapido";
import { lerNumero, valorValido } from "@/lib/lancamento-rapido/valor";
import { oQueMudou } from "./lista";

type CampoComErro = "valor" | "descricao" | "data";

/** 4590 → "45,90": o valor como a pessoa escreveria. */
function valorNoCampo(centavos: number): string {
  return (centavos / 100).toFixed(2).replace(".", ",");
}

/** Rótulo em cima, campo embaixo. O rótulo aponta para o campo (e não o
 * embrulha: embrulhando um select, o nome dele levaria junto todas as opções). */
function Campo(props: { id: string; rotulo: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <label htmlFor={props.id} className="font-medium text-zinc-600 dark:text-zinc-400">
        {props.rotulo}
      </label>
      {props.children}
    </div>
  );
}

const TIPOS: { tipo: TipoLancamento; nome: string; marcado: string }[] = [
  {
    tipo: "despesa",
    nome: "Gasto",
    marcado: "peer-checked:bg-zinc-900 peer-checked:text-white dark:peer-checked:bg-zinc-100 dark:peer-checked:text-zinc-900",
  },
  {
    tipo: "receita",
    nome: "Receita",
    marcado:
      "peer-checked:bg-emerald-700 peer-checked:text-white dark:peer-checked:bg-emerald-400 dark:peer-checked:text-emerald-950",
  },
];

/**
 * A edição de um gasto ou de uma receita, numa folha que sobe de baixo. Salvar
 * e excluir não pedem confirmação: o aviso que aparece depois tem "Desfazer".
 */
export function EditarLancamento(props: {
  lancamento: Lancamento;
  hoje: string;
  membros: Membro[];
  categorias: Categoria[];
  contas: Conta[];
  regras: Regra[];
  onSalvar: (mudancas: AlteracaoLancamento) => Promise<void>;
  onExcluir: () => Promise<void>;
  onFechar: () => void;
}) {
  const { lancamento, hoje, membros, categorias, contas, regras, onSalvar, onExcluir, onFechar } = props;
  const id = useId();
  const folha = useRef<HTMLDialogElement>(null);
  const campoValor = useRef<HTMLInputElement>(null);
  const campoDescricao = useRef<HTMLInputElement>(null);
  const campoData = useRef<HTMLInputElement>(null);

  const [tipo, setTipo] = useState(lancamento.tipo);
  const [valor, setValor] = useState(() => valorNoCampo(lancamento.valorCentavos));
  const [descricao, setDescricao] = useState(lancamento.descricao);
  const [categoriaId, setCategoriaId] = useState(lancamento.categoriaId);
  const [data, setData] = useState(lancamento.data);
  const [contaId, setContaId] = useState(lancamento.contaId ?? "");
  const [pagoPor, setPagoPor] = useState(lancamento.pagoPor ?? "");
  const [erro, setErro] = useState<{ campo: CampoComErro | null; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // O <dialog> nativo prende o foco aqui dentro e fecha com Esc
  useEffect(() => {
    const elemento = folha.current;
    elemento?.showModal();
    return () => elemento?.close();
  }, []);

  // Gasto só vai para categoria de despesa, e receita para de receita
  const opcoes = categorias.filter((item) => item.tipo === tipo);
  const receita = tipo === "receita";

  // Trocou o tipo: a categoria vira a que o texto da descrição indica no tipo
  // novo (ou a de "nada casou"). Voltou ao tipo de antes: volta a categoria de antes.
  function trocarTipo(novo: TipoLancamento) {
    setTipo(novo);
    if (novo === lancamento.tipo) return setCategoriaId(lancamento.categoriaId);
    const pelaDescricao = interpretar(descricao, hoje, { categorias, contas, regras }, novo).categoriaId;
    const seNadaCasar = categorias.find((item) => item.tipo === novo && item.nome === CATEGORIA_QUANDO_NADA_CASA[novo]);
    setCategoriaId(pelaDescricao ?? seNadaCasar?.id ?? categorias.find((item) => item.tipo === novo)?.id ?? "");
  }
  // Gasto é de hoje para trás; um futuro (parcela, conta fixa) pode ficar onde está
  const ultimoDia = lancamento.data > hoje ? lancamento.data : hoje;

  function recusar(campo: CampoComErro, texto: string) {
    setErro({ campo, texto });
    const alvo = campo === "valor" ? campoValor : campo === "descricao" ? campoDescricao : campoData;
    alvo.current?.focus();
  }

  async function executar(acao: () => Promise<void>) {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
    } catch (falha) {
      setErro({ campo: null, texto: mensagemDoErro(falha) });
      setOcupado(false);
    }
  }

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    const numero = lerNumero(valor.trim().replace(/^r\$\s*/i, ""));
    if (!numero || !valorValido(numero.centavos)) return recusar("valor", "Escreva o valor como 50 ou 50,90.");
    if (!descricao.trim()) {
      return recusar("descricao", receita ? "Escreva de onde veio a receita." : "Escreva o que foi o gasto.");
    }
    if (!data || data > ultimoDia) return recusar("data", "Escolha um dia até hoje.");

    const mudancas = oQueMudou(lancamento, {
      tipo,
      valorCentavos: numero.centavos,
      descricao: descricao.trim(),
      categoriaId,
      data,
      contaId: contaId || null,
      pagoPor: pagoPor || null,
    });
    if (Object.keys(mudancas).length === 0) return onFechar();
    void executar(() => onSalvar(mudancas));
  }

  const invalido = (campo: CampoComErro) => erro?.campo === campo;
  const descritoPeloErro = (campo: CampoComErro) => (invalido(campo) ? `${id}-erro` : undefined);

  return (
    <dialog
      ref={folha}
      aria-labelledby={`${id}-titulo`}
      // Esc: fecha pela tela, para o estado dela saber
      onCancel={(evento) => {
        evento.preventDefault();
        if (!ocupado) onFechar();
      }}
      // Toque fora da folha (no fundo escurecido) também fecha
      onClick={(evento) => {
        if (evento.target === folha.current && !ocupado) onFechar();
      }}
      className="mx-auto mt-auto mb-0 max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-0 text-zinc-900 shadow-xl backdrop:bg-zinc-950/40 sm:mb-auto sm:rounded-2xl dark:bg-zinc-900 dark:text-zinc-100"
    >
      <form
        onSubmit={salvar}
        noValidate
        className="flex flex-col gap-4 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),1rem)]"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id={`${id}-titulo`} className="text-lg font-semibold">
            {receita ? "Editar receita" : "Editar gasto"}
          </h2>
          <button type="button" className={`${botaoDiscreto} -mr-3`} onClick={onFechar} disabled={ocupado}>
            Fechar
          </button>
        </div>

        <fieldset>
          <legend className="sr-only">Tipo</legend>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-300 p-1 text-sm dark:border-zinc-700">
            {TIPOS.map((opcao) => (
              <label key={opcao.tipo}>
                <input
                  type="radio"
                  name={`${id}-tipo`}
                  className="peer sr-only"
                  checked={tipo === opcao.tipo}
                  onChange={() => trocarTipo(opcao.tipo)}
                />
                <span
                  className={`flex cursor-pointer items-center justify-center rounded-md px-3 py-1.5 font-medium text-zinc-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-zinc-900 dark:text-zinc-400 dark:peer-focus-visible:outline-zinc-100 ${opcao.marcado}`}
                >
                  {opcao.nome}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <Campo id={`${id}-valor`} rotulo="Valor (R$)">
            <input
              id={`${id}-valor`}
              ref={campoValor}
              className={`${campo} tabular-nums`}
              inputMode="decimal"
              autoComplete="off"
              value={valor}
              aria-invalid={invalido("valor")}
              aria-describedby={descritoPeloErro("valor")}
              onChange={(evento) => setValor(evento.target.value)}
            />
          </Campo>
          <Campo id={`${id}-dia`} rotulo="Dia">
            <input
              id={`${id}-dia`}
              ref={campoData}
              type="date"
              className={campo}
              max={ultimoDia}
              value={data}
              aria-invalid={invalido("data")}
              aria-describedby={descritoPeloErro("data")}
              onChange={(evento) => setData(evento.target.value)}
            />
          </Campo>
        </div>

        <Campo id={`${id}-descricao`} rotulo="Descrição">
          <input
            id={`${id}-descricao`}
            ref={campoDescricao}
            className={campo}
            maxLength={120}
            autoComplete="off"
            value={descricao}
            aria-invalid={invalido("descricao")}
            aria-describedby={descritoPeloErro("descricao")}
            onChange={(evento) => setDescricao(evento.target.value)}
          />
        </Campo>

        <Campo id={`${id}-categoria`} rotulo="Categoria">
          <select id={`${id}-categoria`} className={campo} value={categoriaId} onChange={(evento) => setCategoriaId(evento.target.value)}>
            {opcoes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.icone ? `${item.icone} ${item.nome}` : item.nome}
              </option>
            ))}
          </select>
        </Campo>

        <div className="grid grid-cols-2 gap-3">
          <Campo id={`${id}-conta`} rotulo="Conta">
            <select id={`${id}-conta`} className={campo} value={contaId} onChange={(evento) => setContaId(evento.target.value)}>
              {contas.map((conta) => (
                <option key={conta.id} value={conta.id}>
                  {conta.nome}
                </option>
              ))}
              <option value="">Sem conta</option>
            </select>
          </Campo>
          <Campo id={`${id}-quem-pagou`} rotulo={receita ? "Quem recebeu" : "Quem pagou"}>
            <select id={`${id}-quem-pagou`} className={campo} value={pagoPor} onChange={(evento) => setPagoPor(evento.target.value)}>
              {membros.map((membro) => (
                <option key={membro.id} value={membro.id}>
                  {membro.apelido}
                </option>
              ))}
              <option value="">Ninguém em especial</option>
            </select>
          </Campo>
        </div>

        {erro && (
          <p id={`${id}-erro`} role="alert" className="text-sm text-red-700 dark:text-red-400">
            {erro.texto}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            className={`${botaoPerigo} -ml-3`}
            disabled={ocupado}
            onClick={() => void executar(onExcluir)}
          >
            Excluir
          </button>
          <button type="submit" className={botaoPrincipal} disabled={ocupado}>
            Salvar
          </button>
        </div>
      </form>
    </dialog>
  );
}
