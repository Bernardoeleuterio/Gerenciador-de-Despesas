"use client";

import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { AvisoSemFamilia } from "@/componentes/aviso-sem-familia";
import { Campo } from "@/componentes/campo";
import { mensagemDoErro, semFamilia } from "@/componentes/erros";
import { botaoDiscreto, botaoPerigo, botaoPrincipal, campo, cartao, cartaoLista } from "@/componentes/estilos";
import { Folha } from "@/componentes/folha";
import { faturaDoMes, ehCartao, periodoDaFatura, situacaoDaFatura, type Cartao, type Fatura } from "@/lib/cartao";
import {
  obterRepositorio,
  type AlteracaoConta,
  type Categoria,
  type Familia,
  type Lancamento,
  type Membro,
  type NovaConta,
} from "@/lib/dados";
import { comMaiuscula, formatarReais, nomeDoMes } from "@/lib/formato";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido";
import { mesAnterior, mesDe, mesSeguinte } from "@/lib/meses";

interface Dados {
  hoje: string;
  familia: Familia;
  membros: Membro[];
  categorias: Categoria[];
  cartoes: Cartao[];
  /** O mês das faturas na tela: as que vencem nele. */
  mes: string;
  /** Os lançamentos que cobrem os períodos dessas faturas, de todos os cartões. */
  lancamentos: Lancamento[];
}

type Estado =
  | { tipo: "carregando" }
  | { tipo: "pronto"; dados: Dados }
  | { tipo: "sem-familia" }
  | { tipo: "falhou"; mensagem: string };

/** Os lançamentos que as faturas de `mes` precisam: do começo da primeira ao fim da última. */
async function lancamentosDasFaturas(cartoes: Cartao[], mes: string): Promise<Lancamento[]> {
  if (cartoes.length === 0) return [];
  const periodos = cartoes.map((cartao) => periodoDaFatura(cartao, mes));
  const inicio = periodos.map((periodo) => periodo.inicio).sort()[0];
  const fim = periodos.map((periodo) => periodo.fim).sort().at(-1)!;
  return (await obterRepositorio()).lancamentosEntre(inicio, fim);
}

async function buscarDados(mes?: string): Promise<Dados> {
  const repo = await obterRepositorio();
  const hoje = hojeEmSaoPaulo();
  const [familia, membros, categorias, contas] = await Promise.all([
    repo.familia(),
    repo.membros(),
    repo.categorias(),
    repo.contas(),
  ]);
  const cartoes = contas.filter(ehCartao);
  const mesNaTela = mes ?? mesDe(hoje);
  return {
    hoje,
    familia,
    membros,
    categorias,
    cartoes,
    mes: mesNaTela,
    lancamentos: await lancamentosDasFaturas(cartoes, mesNaTela),
  };
}

function estadoDoErro(erro: unknown): Estado {
  return semFamilia(erro) ? { tipo: "sem-familia" } : { tipo: "falhou", mensagem: mensagemDoErro(erro) };
}

/** "2026-12-03" → "3/12". */
function diaEMes(data: string): string {
  return `${Number(data.slice(8, 10))}/${Number(data.slice(5, 7))}`;
}

/** Só o que mudou no cartão: é o que vai para o banco. */
function oQueMudou(original: Cartao, editado: NovaConta): AlteracaoConta {
  const mudancas: AlteracaoConta = {};
  for (const campo of ["nome", "donoId", "diaFechamento", "diaVencimento"] as const) {
    if (editado[campo] !== undefined && editado[campo] !== original[campo]) {
      Object.assign(mudancas, { [campo]: editado[campo] });
    }
  }
  return mudancas;
}

/**
 * Os cartões de crédito da família e a fatura de cada um, mês a mês. É uma
 * visão à parte: no gasto do mês, a compra conta no dia em que foi feita;
 * aqui, ela aparece na fatura em que vai ser cobrada.
 */
export function Cartoes() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [editando, setEditando] = useState<Cartao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);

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

  const recarregar = useCallback(async (mes?: string) => {
    try {
      setEstado({ tipo: "pronto", dados: await buscarDados(mes) });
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
  const mesDeHoje = mesDe(dados.hoje);

  async function irParaMes(mes: string) {
    setBuscando(true);
    try {
      const lancamentos = await lancamentosDasFaturas(dados.cartoes, mes);
      setEstado({ tipo: "pronto", dados: { ...dados, mes, lancamentos } });
    } catch (erro) {
      setAviso(mensagemDoErro(erro));
    } finally {
      setBuscando(false);
    }
  }

  async function criar(novo: NovaConta) {
    const criado = await (await obterRepositorio()).criarConta(novo);
    await recarregar(dados.mes);
    setAviso(`Pronto: ${criado.nome} entrou nos cartões, e já aparece no lançamento como conta.`);
  }

  async function alterar(original: Cartao, editado: NovaConta) {
    const mudancas = oQueMudou(original, editado);
    if (Object.keys(mudancas).length > 0) {
      await (await obterRepositorio()).alterarConta(original.id, mudancas);
      await recarregar(dados.mes);
      setAviso("Alteração salva. As faturas já seguem os dias novos.");
    }
    setEditando(null);
  }

  async function excluir(cartaoExcluido: Cartao) {
    await (await obterRepositorio()).excluirConta(cartaoExcluido.id);
    await recarregar(dados.mes);
    setEditando(null);
    setAviso(`${cartaoExcluido.nome} saiu dos cartões. Os gastos feitos nele continuam nos meses, sem conta.`);
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="-mt-3 flex flex-col gap-2">
        <p className="text-zinc-600 dark:text-zinc-400">{dados.familia.nome}</p>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          A fatura de cada cartão, mês a mês. No gasto do mês, a compra conta no dia em que foi feita; aqui, ela entra na
          fatura em que vai ser cobrada.
        </p>
      </div>

      {aviso && (
        <p role="status" className="text-sm text-emerald-800 dark:text-emerald-300">
          {aviso}
        </p>
      )}

      {dados.cartoes.length > 0 && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 aria-live="polite" className="text-xl font-semibold tracking-tight">
              Faturas de {nomeDoMes(dados.mes)}
            </h2>
            <div className="-mr-3 flex shrink-0 items-center">
              <Seta anterior disabled={buscando} onClick={() => void irParaMes(mesAnterior(dados.mes))} />
              <Seta disabled={buscando} onClick={() => void irParaMes(mesSeguinte(dados.mes))} />
            </div>
          </div>
          {dados.mes !== mesDeHoje && (
            <button
              type="button"
              className={`${botaoDiscreto} -mt-3 -ml-3 self-start`}
              onClick={() => void irParaMes(mesDeHoje)}
            >
              Voltar para {nomeDoMes(mesDeHoje).split(" ")[0]}
            </button>
          )}
          <div
            aria-busy={buscando}
            className={`flex flex-col gap-6 transition-opacity motion-reduce:transition-none ${buscando ? "opacity-40" : ""}`}
          >
            {dados.cartoes.map((cartaoDaFamilia) => (
              <FaturaDoCartao
                key={cartaoDaFamilia.id}
                cartao={cartaoDaFamilia}
                fatura={faturaDoMes(cartaoDaFamilia, dados.mes, dados.lancamentos)}
                dados={dados}
                onEditar={() => setEditando(cartaoDaFamilia)}
              />
            ))}
          </div>
        </div>
      )}

      {dados.cartoes.length === 0 && (
        <p className="text-zinc-500">
          Nenhum cartão ainda. Adicione o cartão de crédito da casa, com o dia em que a fatura fecha e o dia em que
          vence, para ver a fatura de cada mês.
        </p>
      )}

      <section aria-labelledby="titulo-novo" className={`${cartao} flex flex-col gap-4`}>
        <h2 id="titulo-novo" className="font-medium">
          Novo cartão
        </h2>
        <FormularioDoCartao membros={dados.membros} inicial={null} rotulo="Adicionar" onSalvar={criar} />
      </section>

      {editando && (
        <FolhaDoCartao
          key={editando.id}
          cartao={editando}
          membros={dados.membros}
          onSalvar={(editado) => alterar(editando, editado)}
          onExcluir={() => excluir(editando)}
          onFechar={() => setEditando(null)}
        />
      )}
    </div>
  );
}

function Seta(props: { anterior?: boolean; disabled?: boolean; onClick: () => void }) {
  const { anterior } = props;
  return (
    <button
      type="button"
      aria-label={anterior ? "Mês anterior" : "Próximo mês"}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`${botaoDiscreto} size-11 px-0`}
    >
      <svg aria-hidden viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
        <path d={anterior ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Em que pé está a fatura, numa frase: "Fechou em 3/12 e vence em 10/12.". */
function situacao(fatura: Fatura, hoje: string): string {
  const fecha = diaEMes(fatura.fechamento);
  const vence = diaEMes(fatura.vencimento);
  switch (situacaoDaFatura(fatura, hoje)) {
    case "aberta":
      return `Aberta: fecha em ${fecha} e vence em ${vence}.`;
    case "fechada":
      return fatura.vencimento === hoje ? `Fechou em ${fecha} e vence hoje.` : `Fechou em ${fecha} e vence em ${vence}.`;
    case "vencida":
      return `Venceu em ${vence}.`;
  }
}

function FaturaDoCartao(props: { cartao: Cartao; fatura: Fatura; dados: Dados; onEditar: () => void }) {
  const { cartao: doCartao, fatura, dados, onEditar } = props;
  const id = useId();
  const categoria = new Map(dados.categorias.map((item) => [item.id, item]));
  const dono = dados.membros.find((membro) => membro.id === doCartao.donoId);
  const nomeDaFatura = comMaiuscula(nomeDoMes(fatura.mes).split(" ")[0]);

  return (
    <section aria-labelledby={`${id}-nome`} className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${id}-nome`} className="truncate font-semibold">
            {doCartao.nome}
          </h3>
          <p className="text-sm text-zinc-500">
            Fecha dia {doCartao.diaFechamento} e vence dia {doCartao.diaVencimento}
            {dono ? `. Quem usa: ${dono.apelido}` : ""}.
          </p>
        </div>
        <button type="button" aria-haspopup="dialog" className={`${botaoDiscreto} -mr-3 shrink-0`} onClick={onEditar}>
          Editar<span className="sr-only"> {doCartao.nome}</span>
        </button>
      </div>

      <div className={`${cartao} flex flex-col gap-1`}>
        <p className="text-sm font-medium text-zinc-500">Fatura de {nomeDaFatura.toLowerCase()}</p>
        <p className="text-3xl leading-tight font-semibold tracking-tight tabular-nums">
          {formatarReais(fatura.totalCentavos)}
        </p>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{situacao(fatura, dados.hoje)}</p>
        <p className="text-sm text-zinc-500">
          Compras de {diaEMes(fatura.inicio)} a {diaEMes(fatura.fim)}.
        </p>
      </div>

      {fatura.lancamentos.length === 0 ? (
        <p className="text-sm text-zinc-500">Nenhuma compra nesta fatura.</p>
      ) : (
        <ul className={cartaoLista} aria-label={`Compras da fatura de ${nomeDaFatura.toLowerCase()} do ${doCartao.nome}`}>
          {fatura.lancamentos.map((lancamento) => {
            const estorno = lancamento.tipo === "receita";
            return (
              <li key={lancamento.id} className="flex items-center gap-3 px-4 py-3">
                <span className="w-11 shrink-0 text-sm text-zinc-500 tabular-nums">{diaEMes(lancamento.data)}</span>
                <span aria-hidden className="shrink-0">
                  {categoria.get(lancamento.categoriaId)?.icone ?? "📦"}
                </span>
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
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
                <span
                  className={`shrink-0 font-medium tabular-nums ${estorno ? "text-emerald-700 dark:text-emerald-400" : ""}`}
                >
                  {estorno ? `− ${formatarReais(lancamento.valorCentavos)}` : formatarReais(lancamento.valorCentavos)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function FolhaDoCartao(props: {
  cartao: Cartao;
  membros: Membro[];
  onSalvar: (editado: NovaConta) => Promise<void>;
  onExcluir: () => Promise<void>;
  onFechar: () => void;
}) {
  const { cartao: doCartao, membros, onSalvar, onExcluir, onFechar } = props;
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
            Editar cartão
          </h2>
          <button type="button" className={`${botaoDiscreto} -mr-3`} onClick={onFechar} disabled={ocupado}>
            Fechar
          </button>
        </div>
        <FormularioDoCartao
          membros={membros}
          inicial={doCartao}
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
              Excluir {doCartao.nome}? Os gastos feitos nele continuam nos meses, sem conta, e as faturas dele somem
              daqui.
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

/** O formulário de um cartão: novo (inicial nulo) ou para editar. */
function FormularioDoCartao(props: {
  membros: Membro[];
  inicial: Cartao | null;
  rotulo: string;
  onSalvar: (dados: NovaConta) => Promise<void>;
  extra?: ReactNode;
}) {
  const { membros, inicial, rotulo, onSalvar, extra } = props;
  const id = useId();
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const [donoId, setDonoId] = useState(inicial?.donoId ?? "");
  const [diaFechamento, setDiaFechamento] = useState(inicial?.diaFechamento ?? 1);
  const [diaVencimento, setDiaVencimento] = useState(inicial?.diaVencimento ?? 10);
  const [erro, setErro] = useState<{ campo: "nome" | null; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (!nome.trim()) return setErro({ campo: "nome", texto: "Escreva o nome do cartão, como Nubank." });

    setEnviando(true);
    setErro(null);
    try {
      await onSalvar({ nome: nome.trim(), tipo: "cartao", donoId: donoId || null, diaFechamento, diaVencimento });
      if (!inicial) setNome(""); // pronto para o próximo
    } catch (falha) {
      setErro({ campo: null, texto: mensagemDoErro(falha) });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={salvar} noValidate className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Campo id={`${id}-nome`} rotulo="Nome">
          <input
            id={`${id}-nome`}
            className={campo}
            maxLength={40}
            autoComplete="off"
            placeholder="Nubank"
            value={nome}
            aria-invalid={erro?.campo === "nome"}
            aria-describedby={erro?.campo === "nome" ? `${id}-erro` : undefined}
            onChange={(evento) => setNome(evento.target.value)}
          />
        </Campo>
        <Campo id={`${id}-dono`} rotulo="Quem usa">
          <select id={`${id}-dono`} className={campo} value={donoId} onChange={(evento) => setDonoId(evento.target.value)}>
            {membros.map((membro) => (
              <option key={membro.id} value={membro.id}>
                {membro.apelido}
              </option>
            ))}
            <option value="">Da casa</option>
          </select>
        </Campo>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Campo id={`${id}-fecha`} rotulo="Fatura fecha dia">
          <select
            id={`${id}-fecha`}
            className={campo}
            value={diaFechamento}
            onChange={(evento) => setDiaFechamento(Number(evento.target.value))}
          >
            {DIAS.map((numero) => (
              <option key={numero} value={numero}>
                {numero}
              </option>
            ))}
          </select>
        </Campo>
        <Campo id={`${id}-vence`} rotulo="Vence dia">
          <select
            id={`${id}-vence`}
            className={campo}
            value={diaVencimento}
            onChange={(evento) => setDiaVencimento(Number(evento.target.value))}
          >
            {DIAS.map((numero) => (
              <option key={numero} value={numero}>
                {numero}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <p className="-mt-2 text-xs text-zinc-500">
        Compra feita no dia do fechamento já entra na fatura seguinte. Os dois dias estão no app do banco ou na fatura.
      </p>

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
