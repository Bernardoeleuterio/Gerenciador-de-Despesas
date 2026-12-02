"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Campo } from "@/componentes/campo";
import { mensagemDoErro } from "@/componentes/erros";
import { botaoDiscreto, botaoPerigo, botaoPrincipal, campo } from "@/componentes/estilos";
import { Folha } from "@/componentes/folha";
import { SeletorDeTipo } from "@/componentes/seletor-de-tipo";
import type {
  AlteracaoDasParcelas,
  AlteracaoLancamento,
  Categoria,
  Conta,
  Lancamento,
  Membro,
  Regra,
  TipoLancamento,
} from "@/lib/dados";
import { valorNoCampo } from "@/lib/formato";
import { escreverTags, lerTags } from "@/lib/tags";
import { categoriaDaDescricao } from "@/lib/lancamento-rapido/previa";
import { lerValorDigitado } from "@/lib/lancamento-rapido/valor";
import { quandoVence } from "@/lib/recorrencias";
import { oQueMudou } from "./lista";

type CampoComErro = "valor" | "descricao" | "data";

/** Numa parcela, o que pode mudar junto na compra inteira; o valor e o dia são de cada uma. */
const DA_COMPRA = ["descricao", "categoriaId", "contaId", "pagoPor", "tags"] as const;

/** Separa o que vai para a compra inteira do que fica só nesta parcela. */
function separarDaCompra(mudancas: AlteracaoLancamento): { desta: AlteracaoLancamento; daCompra: AlteracaoDasParcelas } {
  const desta: AlteracaoLancamento = { ...mudancas };
  const daCompra: AlteracaoDasParcelas = {};
  for (const campo of DA_COMPRA) {
    if (mudancas[campo] === undefined) continue;
    Object.assign(daCompra, { [campo]: mudancas[campo] });
    delete desta[campo];
  }
  return { desta, daCompra };
}

/**
 * A edição de um gasto ou de uma receita, numa folha que sobe de baixo. Salvar
 * e excluir não pedem confirmação: o aviso que aparece depois tem "Desfazer".
 *
 * Num previsto (a conta fixa do mês), a folha é a de pagar: o valor vem o
 * esperado, para conferir com o da conta, o dia é o de hoje, e o botão marca
 * como paga.
 *
 * Numa parcela, a descrição, a categoria, a conta, quem pagou e as tags mudam
 * nas parcelas todas (dá para desmarcar); o valor e o dia, só nesta. E dá
 * para excluir só a parcela ou a compra inteira.
 */
export function EditarLancamento(props: {
  lancamento: Lancamento;
  hoje: string;
  eu: Membro;
  membros: Membro[];
  categorias: Categoria[];
  contas: Conta[];
  regras: Regra[];
  /** `daCompra`: numa parcela, o que muda em todas as parcelas da compra. */
  onSalvar: (mudancas: AlteracaoLancamento, daCompra?: AlteracaoDasParcelas) => Promise<void>;
  onExcluir: () => Promise<void>;
  onExcluirCompra: () => Promise<void>;
  onFechar: () => void;
}) {
  const { lancamento, hoje, eu, membros, categorias, contas, regras, onSalvar, onExcluir, onExcluirCompra, onFechar } =
    props;
  const previsto = lancamento.status === "previsto";
  const { parcela } = lancamento;
  const id = useId();
  const campoValor = useRef<HTMLInputElement>(null);
  const campoDescricao = useRef<HTMLInputElement>(null);
  const campoData = useRef<HTMLInputElement>(null);

  const [tipo, setTipo] = useState(lancamento.tipo);
  const [valor, setValor] = useState(() => valorNoCampo(lancamento.valorCentavos));
  const [descricao, setDescricao] = useState(lancamento.descricao);
  const [categoriaId, setCategoriaId] = useState(lancamento.categoriaId);
  // Pagar é hoje (ou no dia em que foi pago); quem paga é quem costuma pagar, ou quem marca
  const [data, setData] = useState(previsto ? hoje : lancamento.data);
  const [contaId, setContaId] = useState(lancamento.contaId ?? "");
  const [pagoPor, setPagoPor] = useState(lancamento.pagoPor ?? (previsto ? eu.id : ""));
  const [tags, setTags] = useState(() => escreverTags(lancamento.tags));
  const [erro, setErro] = useState<{ campo: CampoComErro | null; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // Numa parcela, mudar a descrição ou a categoria quase sempre vale para a compra inteira
  const [naCompraToda, setNaCompraToda] = useState(true);

  // Gasto só vai para categoria de despesa, e receita para de receita
  const opcoes = categorias.filter((item) => item.tipo === tipo);
  const receita = tipo === "receita";

  // Trocou o tipo: a categoria vira a que a descrição indica no tipo novo (ou
  // a de quando nada casa). Voltou ao tipo de antes: volta a categoria de antes.
  function trocarTipo(novo: TipoLancamento) {
    setTipo(novo);
    if (novo === lancamento.tipo) return setCategoriaId(lancamento.categoriaId);
    setCategoriaId(categoriaDaDescricao(descricao, novo, hoje, { categorias, contas, regras }) ?? "");
  }
  // Gasto é de hoje para trás; um futuro (parcela) pode ficar onde está. Pagar, só até hoje.
  const ultimoDia = !previsto && lancamento.data > hoje ? lancamento.data : hoje;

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
    const centavos = lerValorDigitado(valor);
    if (centavos === null) return recusar("valor", "Escreva o valor como 50 ou 50,90.");
    if (!descricao.trim()) {
      return recusar("descricao", receita ? "Escreva de onde veio a receita." : "Escreva o que foi o gasto.");
    }
    if (!data || data > ultimoDia) return recusar("data", "Escolha um dia até hoje.");

    const mudancas = oQueMudou(lancamento, {
      tipo,
      valorCentavos: centavos,
      descricao: descricao.trim(),
      categoriaId,
      data,
      contaId: contaId || null,
      pagoPor: pagoPor || null,
      status: "pago",
      tags: lerTags(tags),
    });
    if (Object.keys(mudancas).length === 0) return onFechar();
    if (parcela && naCompraToda) {
      const { desta, daCompra } = separarDaCompra(mudancas);
      return void executar(() => onSalvar(desta, daCompra));
    }
    void executar(() => onSalvar(mudancas));
  }

  const invalido = (campo: CampoComErro) => erro?.campo === campo;
  const descritoPeloErro = (campo: CampoComErro) => (invalido(campo) ? `${id}-erro` : undefined);
  const titulo = previsto
    ? receita
      ? "Receita a receber"
      : "Conta a pagar"
    : parcela
      ? "Editar parcela"
      : receita
        ? "Editar receita"
        : "Editar gasto";

  return (
    <Folha tituloId={`${id}-titulo`} ocupado={ocupado} onFechar={onFechar}>
      <form
        onSubmit={salvar}
        noValidate
        className="flex flex-col gap-4 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),1rem)]"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id={`${id}-titulo`} className="text-lg font-semibold">
            {titulo}
          </h2>
          <button type="button" className={`${botaoDiscreto} -mr-3`} onClick={onFechar} disabled={ocupado}>
            Fechar
          </button>
        </div>

        {previsto ? (
          <p className="-mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {quandoVence(lancamento, hoje).texto}.{" "}
            {receita ? "Confira o valor que entrou." : "Confira o valor com o da conta antes de marcar como paga."}
          </p>
        ) : parcela ? (
          // Parcela é sempre gasto: não tem o seletor de tipo
          <p className="-mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Parcela {parcela.numero} de {parcela.total} de uma compra parcelada.
          </p>
        ) : (
          <SeletorDeTipo tipo={tipo} onTrocar={trocarTipo} />
        )}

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
          <Campo id={`${id}-dia`} rotulo={previsto ? (receita ? "Recebida em" : "Paga em") : "Dia"}>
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
          <select
            id={`${id}-categoria`}
            className={campo}
            value={categoriaId}
            onChange={(evento) => setCategoriaId(evento.target.value)}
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

        <Campo
          id={`${id}-tags`}
          rotulo="Tags"
          dica="Juntam gastos de categorias diferentes na busca, como os de uma viagem."
        >
          <input
            id={`${id}-tags`}
            className={campo}
            autoComplete="off"
            autoCapitalize="none"
            placeholder="#viagem-praia"
            value={tags}
            onChange={(evento) => setTags(evento.target.value)}
          />
        </Campo>

        {parcela && (
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-zinc-900 dark:accent-zinc-100"
              checked={naCompraToda}
              onChange={(evento) => setNaCompraToda(evento.target.checked)}
            />
            <span>
              Mudar também nas outras {parcela.total - 1} parcelas
              <span className="block text-xs text-zinc-500">
                A descrição, a categoria, a conta, quem pagou e as tags. O valor e o dia são só desta parcela.
              </span>
            </span>
          </label>
        )}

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
            {parcela ? "Excluir parcela" : "Excluir"}
          </button>
          <button type="submit" className={botaoPrincipal} disabled={ocupado}>
            {previsto ? (receita ? "Marcar como recebida" : "Marcar como paga") : "Salvar"}
          </button>
        </div>
        {parcela && (
          <button
            type="button"
            className={`${botaoPerigo} -mt-2 -ml-3 self-start`}
            disabled={ocupado}
            onClick={() => void executar(onExcluirCompra)}
          >
            Excluir a compra inteira ({parcela.total} parcelas)
          </button>
        )}
      </form>
    </Folha>
  );
}
