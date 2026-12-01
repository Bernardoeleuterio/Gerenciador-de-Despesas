"use client";

import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { AvisoSemFamilia } from "@/componentes/aviso-sem-familia";
import { Campo } from "@/componentes/campo";
import { mensagemDoErro, semFamilia } from "@/componentes/erros";
import { botaoDiscreto, botaoPerigo, botaoPrincipal, campo, cartao, cartaoLista } from "@/componentes/estilos";
import { Folha } from "@/componentes/folha";
import { SeletorDeTipo } from "@/componentes/seletor-de-tipo";
import {
  obterRepositorio,
  type AlteracaoRecorrencia,
  type Categoria,
  type Conta,
  type Familia,
  type Membro,
  type NovaRecorrencia,
  type Recorrencia,
  type Regra,
  type TipoLancamento,
} from "@/lib/dados";
import { formatarReais, valorNoCampo } from "@/lib/formato";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido";
import { categoriaDaDescricao } from "@/lib/lancamento-rapido/previa";
import { lerValorDigitado } from "@/lib/lancamento-rapido/valor";
import { todoDia } from "@/lib/recorrencias";

interface Dados {
  hoje: string;
  familia: Familia;
  membros: Membro[];
  categorias: Categoria[];
  contas: Conta[];
  regras: Regra[];
  recorrencias: Recorrencia[];
}

type Estado =
  | { tipo: "carregando" }
  | { tipo: "pronto"; dados: Dados }
  | { tipo: "sem-familia" }
  | { tipo: "falhou"; mensagem: string };

async function buscarDados(): Promise<Dados> {
  const repo = await obterRepositorio();
  const [familia, membros, categorias, contas, regras, recorrencias] = await Promise.all([
    repo.familia(),
    repo.membros(),
    repo.categorias(),
    repo.contas(),
    repo.regras(),
    repo.recorrencias(),
  ]);
  return { hoje: hojeEmSaoPaulo(), familia, membros, categorias, contas, regras, recorrencias };
}

function estadoDoErro(erro: unknown): Estado {
  return semFamilia(erro) ? { tipo: "sem-familia" } : { tipo: "falhou", mensagem: mensagemDoErro(erro) };
}

/** Só o que mudou na conta fixa: é o que vai para o banco. */
function oQueMudou(original: Recorrencia, editada: NovaRecorrencia): AlteracaoRecorrencia {
  const mudancas: AlteracaoRecorrencia = {};
  for (const campo of ["tipo", "descricao", "valorCentavos", "dia", "categoriaId", "contaId", "pagoPor"] as const) {
    if (editada[campo] !== undefined && editada[campo] !== original[campo]) {
      Object.assign(mudancas, { [campo]: editada[campo] });
    }
  }
  return mudancas;
}

/**
 * As contas fixas da família: o que se repete todo mês. Cada uma aparece
 * sozinha na tela do mês, prevista, até alguém marcar como paga.
 */
export function ContasFixas() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [editando, setEditando] = useState<Recorrencia | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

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

  const recarregar = useCallback(async () => {
    try {
      setEstado({ tipo: "pronto", dados: await buscarDados() });
    } catch (erro) {
      setEstado(estadoDoErro(erro));
    }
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

  const { dados } = estado;

  async function criar(nova: NovaRecorrencia) {
    const repo = await obterRepositorio();
    const criada = await repo.criarRecorrencia(nova);
    // A deste mês já nasce prevista: aparece na tela do mês sem esperar o mês que vem
    await repo.gerarPrevistos();
    await recarregar();
    setAviso(`Pronto: ${criada.descricao} entrou nas contas fixas, e a deste mês já aparece na tela do mês.`);
  }

  async function alterar(original: Recorrencia, editada: NovaRecorrencia) {
    const mudancas = oQueMudou(original, editada);
    if (Object.keys(mudancas).length > 0) {
      await (await obterRepositorio()).alterarRecorrencia(original.id, mudancas);
      await recarregar();
      setAviso("Alteração salva. A deste mês, se ainda não foi paga, mudou junto.");
    }
    setEditando(null);
  }

  async function excluir(recorrencia: Recorrencia) {
    await (await obterRepositorio()).excluirRecorrencia(recorrencia.id);
    await recarregar();
    setEditando(null);
    setAviso(`${recorrencia.descricao} saiu das contas fixas. O que já foi pago continua nos meses.`);
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="-mt-3 flex flex-col gap-2">
        <p className="text-zinc-600 dark:text-zinc-400">{dados.familia.nome}</p>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          O que se repete todo mês: aluguel, luz, internet, uma assinatura — e o salário. Cada conta aparece sozinha na
          tela do mês, prevista, até alguém marcar como paga, com o valor que veio.
        </p>
      </div>

      {aviso && (
        <p role="status" className="text-sm text-emerald-800 dark:text-emerald-300">
          {aviso}
        </p>
      )}

      <ListaDeContasFixas dados={dados} onEditar={setEditando} />

      <section aria-labelledby="titulo-nova" className={`${cartao} flex flex-col gap-4`}>
        <h2 id="titulo-nova" className="font-medium">
          Nova conta fixa
        </h2>
        <FormularioDeContaFixa dados={dados} inicial={null} rotulo="Adicionar" onSalvar={criar} />
      </section>

      {editando && (
        <FolhaDaContaFixa
          key={editando.id}
          recorrencia={editando}
          dados={dados}
          onSalvar={(editada) => alterar(editando, editada)}
          onExcluir={() => excluir(editando)}
          onFechar={() => setEditando(null)}
        />
      )}
    </div>
  );
}

function ListaDeContasFixas(props: { dados: Dados; onEditar: (recorrencia: Recorrencia) => void }) {
  const { dados, onEditar } = props;
  const { recorrencias } = dados;
  const categoria = new Map(dados.categorias.map((item) => [item.id, item]));
  const membro = new Map(dados.membros.map((item) => [item.id, item]));
  // "Todo dia 5, Ana recebe": com dois salários no mesmo dia, é o que diferencia
  const quando = (recorrencia: Recorrencia) => {
    const pessoa = recorrencia.pagoPor ? membro.get(recorrencia.pagoPor)?.apelido : undefined;
    const quem = pessoa ? `, ${pessoa} ${recorrencia.tipo === "receita" ? "recebe" : "paga"}` : "";
    return `${todoDia(recorrencia)}${quem}`;
  };

  if (recorrencias.length === 0) {
    return (
      <p className="text-zinc-500">
        Nenhuma conta fixa ainda. Comece pelas que chegam todo mês, como o aluguel, a luz e a internet.
      </p>
    );
  }

  return (
    <section aria-labelledby="titulo-contas-fixas" className="flex flex-col gap-3">
      <h2 id="titulo-contas-fixas" className="text-sm font-medium text-zinc-500">
        {recorrencias.length === 1 ? "1 conta fixa" : `${recorrencias.length} contas fixas`}
      </h2>
      <ul className={cartaoLista}>
        {recorrencias.map((recorrencia) => {
          const receita = recorrencia.tipo === "receita";
          return (
            <li key={recorrencia.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => onEditar(recorrencia)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900 dark:hover:bg-zinc-900 dark:focus-visible:outline-zinc-100"
              >
                <span className="sr-only">Editar: </span>
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800"
                >
                  {categoria.get(recorrencia.categoriaId)?.icone ?? "📦"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{recorrencia.descricao}</span>
                  <span className="block truncate text-sm text-zinc-500">{quando(recorrencia)}</span>
                </span>
                <span
                  className={`shrink-0 font-medium tabular-nums ${receita ? "text-emerald-700 dark:text-emerald-400" : ""}`}
                >
                  {receita
                    ? `+ ${formatarReais(recorrencia.valorCentavos)}`
                    : formatarReais(recorrencia.valorCentavos)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function FolhaDaContaFixa(props: {
  recorrencia: Recorrencia;
  dados: Dados;
  onSalvar: (editada: NovaRecorrencia) => Promise<void>;
  onExcluir: () => Promise<void>;
  onFechar: () => void;
}) {
  const { recorrencia, dados, onSalvar, onExcluir, onFechar } = props;
  const id = useId();
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function excluir() {
    setOcupado(true);
    setErro(null);
    try {
      await onExcluir();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
      setOcupado(false);
    }
  }

  return (
    <Folha tituloId={`${id}-titulo`} ocupado={ocupado} onFechar={onFechar}>
      <div className="flex flex-col gap-4 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),1rem)]">
        <div className="flex items-center justify-between gap-3">
          <h2 id={`${id}-titulo`} className="text-lg font-semibold">
            Editar conta fixa
          </h2>
          <button type="button" className={`${botaoDiscreto} -mr-3`} onClick={onFechar} disabled={ocupado}>
            Fechar
          </button>
        </div>
        <FormularioDeContaFixa
          dados={dados}
          inicial={recorrencia}
          rotulo="Salvar"
          onSalvar={onSalvar}
          extra={
            !confirmando && (
              <button
                type="button"
                className={`${botaoPerigo} -ml-3`}
                disabled={ocupado}
                onClick={() => setConfirmando(true)}
              >
                Excluir
              </button>
            )
          }
        />
        {confirmando && (
          <div className="flex flex-col gap-3 rounded-lg bg-red-50 p-3 text-sm dark:bg-red-950/40">
            <p>
              Excluir {recorrencia.descricao}? A deste mês, se ainda não foi paga, sai junto. O que já foi pago continua
              nos meses.
            </p>
            <div className="flex gap-2">
              <button type="button" className={botaoPerigo} disabled={ocupado} onClick={() => void excluir()}>
                Excluir
              </button>
              <button type="button" className={botaoDiscreto} disabled={ocupado} onClick={() => setConfirmando(false)}>
                Cancelar
              </button>
            </div>
          </div>
        )}
        {erro && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {erro}
          </p>
        )}
      </div>
    </Folha>
  );
}

const DIAS = Array.from({ length: 31 }, (_, indice) => indice + 1);

/**
 * O formulário de uma conta fixa: nova (inicial nulo) ou para editar. A
 * categoria acompanha o que se escreve na descrição ("luz" → Contas da casa)
 * até a pessoa escolher uma.
 */
function FormularioDeContaFixa(props: {
  dados: Dados;
  inicial: Recorrencia | null;
  rotulo: string;
  onSalvar: (dados: NovaRecorrencia) => Promise<void>;
  extra?: ReactNode;
}) {
  const { dados, inicial, rotulo, onSalvar, extra } = props;
  const { hoje, categorias, contas, regras, membros } = dados;
  const id = useId();
  const catalogo = { categorias, contas, regras };
  const comecoDoTipo = (tipo: TipoLancamento) => categoriaDaDescricao("", tipo, hoje, catalogo) ?? "";

  const [tipo, setTipo] = useState<TipoLancamento>(inicial?.tipo ?? "despesa");
  const [descricao, setDescricao] = useState(inicial?.descricao ?? "");
  const [valor, setValor] = useState(inicial ? valorNoCampo(inicial.valorCentavos) : "");
  const [dia, setDia] = useState(inicial?.dia ?? Number(hoje.slice(8, 10)));
  const [categoriaId, setCategoriaId] = useState(inicial?.categoriaId ?? comecoDoTipo("despesa"));
  const [categoriaEscolhida, setCategoriaEscolhida] = useState(inicial !== null);
  const [contaId, setContaId] = useState(inicial?.contaId ?? "");
  const [pagoPor, setPagoPor] = useState(inicial?.pagoPor ?? "");
  const [erro, setErro] = useState<{ campo: "valor" | "descricao" | null; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  const receita = tipo === "receita";
  const opcoes = categorias.filter((item) => item.tipo === tipo);

  function mudarDescricao(nova: string) {
    setDescricao(nova);
    if (!categoriaEscolhida) setCategoriaId(categoriaDaDescricao(nova, tipo, hoje, catalogo) ?? "");
  }

  function trocarTipo(novo: TipoLancamento) {
    setTipo(novo);
    setCategoriaId(categoriaDaDescricao(descricao, novo, hoje, catalogo) ?? "");
    setCategoriaEscolhida(false);
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const centavos = lerValorDigitado(valor);
    if (!descricao.trim()) {
      return setErro({ campo: "descricao", texto: receita ? "Escreva o nome, como salário." : "Escreva o nome, como luz ou aluguel." });
    }
    if (centavos === null) return setErro({ campo: "valor", texto: "Escreva o valor como 50 ou 50,90." });

    setEnviando(true);
    setErro(null);
    try {
      await onSalvar({
        tipo,
        descricao: descricao.trim(),
        valorCentavos: centavos,
        dia,
        categoriaId,
        contaId: contaId || null,
        pagoPor: pagoPor || null,
      });
      if (!inicial) {
        // Pronto para a próxima
        setDescricao("");
        setValor("");
        setCategoriaId(comecoDoTipo(tipo));
        setCategoriaEscolhida(false);
      }
    } catch (falha) {
      setErro({ campo: null, texto: mensagemDoErro(falha) });
    } finally {
      setEnviando(false);
    }
  }

  const invalido = (campo: "valor" | "descricao") => erro?.campo === campo;
  const descritoPeloErro = (campo: "valor" | "descricao") => (invalido(campo) ? `${id}-erro` : undefined);

  return (
    <form onSubmit={salvar} noValidate className="flex flex-col gap-4">
      <SeletorDeTipo tipo={tipo} onTrocar={trocarTipo} />

      <Campo id={`${id}-descricao`} rotulo="Descrição">
        <input
          id={`${id}-descricao`}
          className={campo}
          maxLength={120}
          autoComplete="off"
          placeholder={receita ? "salário" : "luz"}
          value={descricao}
          aria-invalid={invalido("descricao")}
          aria-describedby={descritoPeloErro("descricao")}
          onChange={(evento) => mudarDescricao(evento.target.value)}
        />
      </Campo>

      <div className="grid grid-cols-2 gap-3">
        <Campo id={`${id}-valor`} rotulo="Valor (R$)">
          <input
            id={`${id}-valor`}
            className={`${campo} tabular-nums`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            value={valor}
            aria-invalid={invalido("valor")}
            aria-describedby={descritoPeloErro("valor")}
            onChange={(evento) => setValor(evento.target.value)}
          />
        </Campo>
        <Campo
          id={`${id}-dia`}
          rotulo={receita ? "Entra todo dia" : "Vence todo dia"}
          dica={dia > 28 ? "Em mês mais curto, no último dia." : undefined}
        >
          <select id={`${id}-dia`} className={campo} value={dia} onChange={(evento) => setDia(Number(evento.target.value))}>
            {DIAS.map((numero) => (
              <option key={numero} value={numero}>
                {numero}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      {!receita && (
        <p className="-mt-2 text-xs text-zinc-500">
          Conta que muda todo mês, como a de luz? Ponha um valor aproximado: o de verdade você confere ao marcar como paga.
        </p>
      )}

      <Campo id={`${id}-categoria`} rotulo="Categoria">
        <select
          id={`${id}-categoria`}
          className={campo}
          value={categoriaId}
          onChange={(evento) => {
            setCategoriaId(evento.target.value);
            setCategoriaEscolhida(true);
          }}
        >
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
        <Campo id={`${id}-quem`} rotulo={receita ? "Quem recebe" : "Quem paga"}>
          <select id={`${id}-quem`} className={campo} value={pagoPor} onChange={(evento) => setPagoPor(evento.target.value)}>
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

      <div className={`flex items-center gap-3 pt-1 ${extra ? "justify-between" : "justify-end"}`}>
        {extra}
        <button type="submit" className={botaoPrincipal} disabled={enviando}>
          {enviando ? "Salvando…" : rotulo}
        </button>
      </div>
    </form>
  );
}
