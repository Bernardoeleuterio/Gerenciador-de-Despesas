"use client";

import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { AvisoDesfazer, type Aviso } from "@/componentes/aviso-desfazer";
import { AvisoSemFamilia } from "@/componentes/aviso-sem-familia";
import { Campo } from "@/componentes/campo";
import { mensagemDoErro, semFamilia } from "@/componentes/erros";
import { botaoDiscreto, botaoPerigo, botaoPrincipal, campo, cartao, cartaoLista } from "@/componentes/estilos";
import { Folha } from "@/componentes/folha";
import { IconeDaSituacao } from "@/componentes/icone-da-situacao";
import { BarraDoLimite, fraseDaSituacao, fraseDoRitmo, LinhaDaSituacao } from "@/componentes/orcamento";
import { SetaDoMes } from "@/componentes/seta-do-mes";
import {
  obterRepositorio,
  type AlteracaoMeta,
  type Categoria,
  type Familia,
  type Lancamento,
  type Meta,
  type MovimentoDaMeta,
  type NovaMeta,
  type Orcamento,
  type Recorrencia,
} from "@/lib/dados";
import { comMaiuscula, formatarReais, nomeDoMes, valorNoCampo } from "@/lib/formato";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido";
import { lerValorDigitado } from "@/lib/lancamento-rapido/valor";
import { diasNoMes, mesAnterior, mesDe, mesSeguinte } from "@/lib/meses";
import {
  guardadoNoMes,
  limiteNoMes,
  MESES_DA_MEDIA,
  mediaDeGasto,
  orcamentoDasCategorias,
  porcentagemDoLimite,
  progressoDaMeta,
  proximoLimite,
  rendaComDestino,
  ritmoDoMes,
  situacaoDoLimite,
  totalDoOrcamento,
  type LinhaDoOrcamento,
} from "@/lib/orcamento";

interface Dados {
  hoje: string;
  familia: Familia;
  /** Só as de gasto: orçamento é de gasto. As de receita entram na renda pelos lançamentos. */
  categorias: Categoria[];
  orcamentos: Orcamento[];
  /** As contas fixas: o ritmo conta cada uma inteira, a partir do vencimento. */
  recorrencias: Recorrencia[];
  metas: Meta[];
  movimentos: MovimentoDaMeta[];
  /** O mês na tela, `AAAA-MM`. */
  mes: string;
  /** Do mês na tela e dos três de antes: o mês para o orçamento; os de antes, para a média. */
  lancamentos: Lancamento[];
}

type Estado =
  | { tipo: "carregando" }
  | { tipo: "pronto"; dados: Dados }
  | { tipo: "sem-familia" }
  | { tipo: "falhou"; mensagem: string };

/** O que está aberto por cima da tela. */
type Aberto =
  | { tipo: "limite"; categoria: Categoria }
  | { tipo: "meta"; meta: Meta }
  | { tipo: "guardar" | "tirar"; meta: Meta }
  | null;

/** Os lançamentos do mês e dos três de antes, de uma vez. */
async function lancamentosParaOMes(mes: string): Promise<Lancamento[]> {
  let primeiro = mes;
  for (let i = 0; i < MESES_DA_MEDIA; i++) primeiro = mesAnterior(primeiro);
  const ultimoDia = `${mes}-${String(diasNoMes(mes)).padStart(2, "0")}`;
  return (await obterRepositorio()).lancamentosEntre(`${primeiro}-01`, ultimoDia);
}

async function buscarDados(mes?: string): Promise<Dados> {
  const repo = await obterRepositorio();
  const hoje = hojeEmSaoPaulo();
  const mesNaTela = mes ?? mesDe(hoje);
  const [familia, categorias, orcamentos, recorrencias, metas, movimentos, lancamentos] = await Promise.all([
    repo.familia(),
    repo.categorias(),
    repo.orcamentos(),
    repo.recorrencias(),
    repo.metas(),
    repo.movimentosDasMetas(),
    lancamentosParaOMes(mesNaTela),
  ]);
  return {
    hoje,
    familia,
    categorias: categorias.filter((categoria) => categoria.tipo === "despesa"),
    orcamentos,
    recorrencias,
    metas,
    movimentos,
    mes: mesNaTela,
    lancamentos,
  };
}

function estadoDoErro(erro: unknown): Estado {
  return semFamilia(erro) ? { tipo: "sem-familia" } : { tipo: "falhou", mensagem: mensagemDoErro(erro) };
}

/** "dezembro de 2026" → "dezembro": dentro de uma frase, o ano do mês na tela é óbvio. */
function soOMes(mes: string): string {
  return nomeDoMes(mes).split(" ")[0];
}

/**
 * O orçamento da família, mês a mês: a renda com destino, o limite de cada
 * categoria contra o gasto do mês (com o ritmo, no mês de hoje) e as metas
 * de economia. O limite definido num mês vale dele em diante, até alguém mudar.
 */
export function TelaDoOrcamento() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [aberto, setAberto] = useState<Aberto>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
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

  const mudarDados = useCallback((mudar: (dados: Dados) => Dados) => {
    setEstado((atual) => (atual.tipo === "pronto" ? { tipo: "pronto", dados: mudar(atual.dados) } : atual));
  }, []);

  /** Busca de novo os limites, as metas e o que foi guardado: depois de cada mudança. */
  const atualizarPlano = useCallback(async () => {
    const repo = await obterRepositorio();
    const [orcamentos, metas, movimentos] = await Promise.all([repo.orcamentos(), repo.metas(), repo.movimentosDasMetas()]);
    mudarDados((dados) => ({ ...dados, orcamentos, metas, movimentos }));
  }, [mudarDados]);

  /** Um aviso com "Desfazer": o desfazer refaz o plano e avisa que desfez. */
  const avisarComDesfazer = useCallback(
    (texto: string, desfazer: () => Promise<unknown>, desfeito = "Desfeito.") => {
      const chave = `${texto}-${Date.now()}`;
      setAviso({
        chave,
        texto,
        desfazer: () => {
          desfazer()
            .then(() => atualizarPlano())
            .then(
              () => setAviso({ chave: `${chave}-desfeito`, texto: desfeito }),
              (erro: unknown) => setAviso({ chave: `${chave}-erro`, texto: mensagemDoErro(erro) }),
            );
        },
      });
    },
    [atualizarPlano],
  );

  const sumirAviso = useCallback(() => setAviso(null), []);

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
            buscarDados().then(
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
  const mesDeHoje = mesDe(dados.hoje);

  async function irParaMes(mes: string) {
    setBuscando(true);
    try {
      const lancamentos = await lancamentosParaOMes(mes);
      mudarDados((atual) => ({ ...atual, mes, lancamentos }));
    } catch (erro) {
      setAviso({ chave: `mes-${mes}`, texto: mensagemDoErro(erro) });
    } finally {
      setBuscando(false);
    }
  }

  // --- Limites ----------------------------------------------------------------

  async function definirLimite(categoria: Categoria, limiteCentavos: number | null) {
    const repo = await obterRepositorio();
    const { mes } = dados;
    // O que havia neste mês, para o "Desfazer" voltar exatamente a ele
    const antes = dados.orcamentos.find((item) => item.categoriaId === categoria.id && item.mes === mes) ?? null;
    const definido = await repo.definirOrcamento(categoria.id, mes, limiteCentavos);
    await atualizarPlano();
    setAberto(null);
    avisarComDesfazer(
      limiteCentavos === null
        ? `${categoria.nome} ficou sem limite de ${soOMes(mes)} em diante.`
        : `Limite de ${categoria.nome}: ${formatarReais(limiteCentavos)} por mês, de ${soOMes(mes)} em diante.`,
      () =>
        antes
          ? repo.definirOrcamento(categoria.id, mes, antes.limiteCentavos)
          : repo.excluirOrcamento(definido.id),
      "Alteração desfeita.",
    );
  }

  // --- Metas ------------------------------------------------------------------

  async function criarMeta(nova: NovaMeta) {
    const repo = await obterRepositorio();
    const criada = await repo.criarMeta(nova);
    await atualizarPlano();
    avisarComDesfazer(`Pronto: ${criada.nome} entrou nas metas.`, () => repo.excluirMeta(criada.id), "Meta desfeita.");
  }

  async function alterarMeta(original: Meta, mudancas: AlteracaoMeta) {
    if (Object.keys(mudancas).length > 0) {
      const repo = await obterRepositorio();
      await repo.alterarMeta(original.id, mudancas);
      await atualizarPlano();
      const antes = Object.fromEntries(
        Object.keys(mudancas).map((campo) => [campo, original[campo as keyof AlteracaoMeta]]),
      ) as AlteracaoMeta;
      avisarComDesfazer("Alteração salva.", () => repo.alterarMeta(original.id, antes), "Alteração desfeita.");
    }
    setAberto(null);
  }

  async function excluirMeta(meta: Meta) {
    const repo = await obterRepositorio();
    // Para o "Desfazer": a meta volta, com o que foi guardado nela (outros ids)
    const guardados = dados.movimentos.filter((movimento) => movimento.metaId === meta.id);
    await repo.excluirMeta(meta.id);
    await atualizarPlano();
    setAberto(null);
    avisarComDesfazer(`${meta.nome} saiu das metas.`, async () => {
      const devolvida = await repo.criarMeta({
        nome: meta.nome,
        alvoCentavos: meta.alvoCentavos,
        porMesCentavos: meta.porMesCentavos,
        desde: meta.desde,
      });
      // Do mais antigo para o mais recente: a ordem do mesmo dia se mantém
      for (const movimento of [...guardados].reverse()) {
        await repo.movimentarMeta({ metaId: devolvida.id, data: movimento.data, valorCentavos: movimento.valorCentavos });
      }
    }, "Exclusão desfeita.");
  }

  async function movimentar(meta: Meta, valorCentavos: number, data: string) {
    const repo = await obterRepositorio();
    const feito = await repo.movimentarMeta({ metaId: meta.id, data, valorCentavos });
    await atualizarPlano();
    setAberto(null);
    avisarComDesfazer(
      valorCentavos > 0
        ? `${formatarReais(valorCentavos)} guardados em ${meta.nome}.`
        : `${formatarReais(-valorCentavos)} tirados de ${meta.nome}.`,
      () => repo.excluirMovimento(feito.id),
    );
  }

  return (
    <>
      <div className="flex flex-col gap-8">
        <div className="-mt-3 flex flex-col gap-2">
          <p className="text-zinc-600 dark:text-zinc-400">{dados.familia.nome}</p>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Quanto cada categoria pode gastar por mês, e quanto guardar para as metas. O limite vale do mês em que é
            definido em diante, até alguém mudar.
          </p>
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 aria-live="polite" className="text-xl font-semibold tracking-tight">
              {comMaiuscula(nomeDoMes(dados.mes))}
            </h2>
            <div className="-mr-3 flex shrink-0 items-center">
              <SetaDoMes direcao="anterior" disabled={buscando} onClick={() => void irParaMes(mesAnterior(dados.mes))} />
              <SetaDoMes direcao="seguinte" disabled={buscando} onClick={() => void irParaMes(mesSeguinte(dados.mes))} />
            </div>
          </div>
          {dados.mes !== mesDeHoje && (
            <button
              type="button"
              className={`${botaoDiscreto} -mt-3 -ml-3 self-start`}
              onClick={() => void irParaMes(mesDeHoje)}
            >
              Voltar para {soOMes(mesDeHoje)}
            </button>
          )}
        </div>

        <div
          aria-busy={buscando}
          className={`flex flex-col gap-10 transition-opacity motion-reduce:transition-none ${buscando ? "opacity-40" : ""}`}
        >
          <RendaComDestinoDoMes dados={dados} />
          <CategoriasDoOrcamento dados={dados} onAbrir={(categoria) => setAberto({ tipo: "limite", categoria })} />
          <MetasDeEconomia
            dados={dados}
            onCriar={criarMeta}
            onEditar={(meta) => setAberto({ tipo: "meta", meta })}
            onMovimentar={(meta, tipo) => setAberto({ tipo, meta })}
          />
        </div>
      </div>

      {aberto?.tipo === "limite" && (
        <FolhaDoLimite
          key={aberto.categoria.id}
          categoria={aberto.categoria}
          dados={dados}
          onSalvar={(limite) => definirLimite(aberto.categoria, limite)}
          onFechar={() => setAberto(null)}
        />
      )}
      {aberto?.tipo === "meta" && (
        <FolhaDaMeta
          key={aberto.meta.id}
          meta={aberto.meta}
          onSalvar={(mudancas) => alterarMeta(aberto.meta, mudancas)}
          onExcluir={() => excluirMeta(aberto.meta)}
          onFechar={() => setAberto(null)}
        />
      )}
      {(aberto?.tipo === "guardar" || aberto?.tipo === "tirar") && (
        <FolhaDoMovimento
          key={`${aberto.tipo}-${aberto.meta.id}`}
          tipo={aberto.tipo}
          meta={aberto.meta}
          dados={dados}
          onSalvar={(valor, data) => movimentar(aberto.meta, aberto.tipo === "guardar" ? valor : -valor, data)}
          onFechar={() => setAberto(null)}
        />
      )}

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 pb-[max(env(safe-area-inset-bottom),1rem)]">
        <AvisoDesfazer aviso={aviso} onSumir={sumirAviso} />
      </div>
    </>
  );
}

// --- Renda com destino --------------------------------------------------------

/** Uma linha da conta de recibo: o nome à esquerda, o valor à direita; o resultado vem depois de um traço. */
function LinhaDaConta(props: { nome: string; centavos: number; entrada?: boolean; resultado?: boolean }) {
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
 * A renda com destino, o jeito "envelope": da renda do mês, quanto já tem
 * destino — os limites das categorias e o que vai para as metas — e quanto
 * ainda não tem. É o plano: conta o limite, não o gasto.
 */
function RendaComDestinoDoMes({ dados }: { dados: Dados }) {
  const doMes = dados.lancamentos.filter((lancamento) => mesDe(lancamento.data) === dados.mes);
  const conta = rendaComDestino({
    lancamentos: doMes,
    orcamentos: dados.orcamentos,
    metas: dados.metas,
    movimentos: dados.movimentos,
    mes: dados.mes,
  });
  const destinos = conta.limitesCentavos + conta.metasCentavos;

  return (
    <section aria-labelledby="renda-com-destino" className="flex flex-col gap-2">
      <h3 id="renda-com-destino" className="text-sm font-medium text-zinc-500">
        Renda com destino
      </h3>
      {conta.rendaCentavos === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Nenhuma renda lançada em {soOMes(dados.mes)}. Lance o que entra, como{" "}
          <span className="font-medium whitespace-nowrap text-zinc-700 dark:text-zinc-300">+3500 salário</span>, para ver
          quanto dela já tem destino.
          {destinos > 0 && ` Os limites e as metas do mês somam ${formatarReais(destinos)}.`}
        </p>
      ) : (
        <>
          <dl className="flex flex-col gap-1.5">
            <LinhaDaConta nome="Renda do mês" centavos={conta.rendaCentavos} entrada />
            <LinhaDaConta nome="Limites das categorias" centavos={conta.limitesCentavos} />
            <LinhaDaConta nome="Metas" centavos={conta.metasCentavos} />
            <LinhaDaConta
              nome={conta.semDestinoCentavos < 0 ? "Passou da renda" : "Sem destino"}
              centavos={Math.abs(conta.semDestinoCentavos)}
              resultado
            />
          </dl>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {conta.semDestinoCentavos > 0
              ? "Dá para pôr numa categoria ou numa meta — ou deixar de folga."
              : conta.semDestinoCentavos === 0
                ? "Toda a renda do mês tem destino."
                : "Os limites e as metas passam do que entra no mês: vale diminuir algum."}
            {" A renda conta o que já entrou e o que ainda vai entrar."}
          </p>
        </>
      )}
    </section>
  );
}

// --- Categorias ---------------------------------------------------------------

function CategoriasDoOrcamento(props: { dados: Dados; onAbrir: (categoria: Categoria) => void }) {
  const { dados, onAbrir } = props;
  const doMes = dados.lancamentos.filter((lancamento) => mesDe(lancamento.data) === dados.mes);
  const linhas = orcamentoDasCategorias(doMes, dados.orcamentos, dados.mes, dados.categorias);
  const total = totalDoOrcamento(linhas);
  const ritmo = ritmoDoMes(linhas, dados.recorrencias, dados.mes, dados.hoje);
  const categoria = new Map(dados.categorias.map((item) => [item.id, item]));
  const futuro = dados.mes > mesDe(dados.hoje);

  return (
    <section aria-labelledby="categorias-do-orcamento" className="flex flex-col gap-3">
      <h3 id="categorias-do-orcamento" className="text-sm font-medium text-zinc-500">
        Limites das categorias
      </h3>

      {total.limiteCentavos > 0 ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <p>
              <span className="font-medium tabular-nums">{formatarReais(total.gastoCentavos)}</span>
              <span className="text-zinc-600 dark:text-zinc-400"> de {formatarReais(total.limiteCentavos)}</span>
            </p>
            <p className="shrink-0 text-sm text-zinc-500 tabular-nums">
              {porcentagemDoLimite(total.gastoCentavos, total.limiteCentavos)}%
            </p>
          </div>
          <BarraDoLimite
            gastoCentavos={total.gastoCentavos}
            limiteCentavos={total.limiteCentavos}
            previstoCentavos={total.previstoCentavos}
            situacao={situacaoDoLimite(total.gastoCentavos, total.limiteCentavos)}
            ritmo={ritmo ? ritmo.esperadoCentavos / total.limiteCentavos : undefined}
          />
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {ritmo
              ? fraseDoRitmo(ritmo)
              : futuro
                ? `O mês ainda não começou: é o plano de ${soOMes(dados.mes)}.`
                : `${comMaiuscula(soOMes(dados.mes))} fechou com ${formatarReais(total.gastoCentavos)} nas categorias com limite.`}
          </p>
        </div>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Nenhuma categoria com limite em {soOMes(dados.mes)}. Toque numa categoria para dizer quanto ela pode gastar
          por mês.
        </p>
      )}

      <ul className={cartaoLista}>
        {linhas.map((linha) => (
          <li key={linha.categoriaId}>
            <LinhaDaCategoria
              linha={linha}
              esperadoCentavos={ritmo?.esperadoPorCategoria.get(linha.categoriaId)}
              categoria={categoria.get(linha.categoriaId)!}
              onAbrir={() => onAbrir(categoria.get(linha.categoriaId)!)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function LinhaDaCategoria(props: {
  linha: LinhaDoOrcamento;
  /** No mês de hoje, onde o gasto estaria no ritmo. */
  esperadoCentavos?: number;
  categoria: Categoria;
  onAbrir: () => void;
}) {
  const { linha, esperadoCentavos, categoria, onAbrir } = props;
  const { limiteCentavos, gastoCentavos, previstoCentavos, situacao } = linha;

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onAbrir}
      className="flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900 dark:hover:bg-zinc-900 dark:focus-visible:outline-zinc-100"
    >
      {/* O gasto em cima e o limite embaixo, à direita: lê-se "R$ 285,30 de R$ 650,00" */}
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate">
          <span aria-hidden className="mr-2">
            {categoria.icone ?? "📦"}
          </span>
          {categoria.nome}
        </span>
        <span className="shrink-0 font-medium tabular-nums">{formatarReais(gastoCentavos)}</span>
      </span>
      {limiteCentavos !== null && situacao !== null ? (
        <>
          {/* Pelo topo, e não pela linha de base: o ícone da situação desalinharia os dois lados */}
          <span className="flex items-start justify-between gap-3">
            <LinhaDaSituacao situacao={situacao}>
              {fraseDaSituacao(gastoCentavos, limiteCentavos, situacao)}
              {previstoCentavos > 0 && `. Ainda a pagar: ${formatarReais(previstoCentavos)}`}
            </LinhaDaSituacao>
            <span className="shrink-0 text-sm text-zinc-500 tabular-nums">de {formatarReais(limiteCentavos)}</span>
          </span>
          <span className="mt-1.5 block">
            <BarraDoLimite
              gastoCentavos={gastoCentavos}
              limiteCentavos={limiteCentavos}
              previstoCentavos={previstoCentavos}
              situacao={situacao}
              ritmo={esperadoCentavos === undefined ? undefined : esperadoCentavos / limiteCentavos}
            />
          </span>
        </>
      ) : (
        <span className="text-sm text-zinc-500">Sem limite</span>
      )}
    </button>
  );
}

function FolhaDoLimite(props: {
  categoria: Categoria;
  dados: Dados;
  onSalvar: (limiteCentavos: number | null) => Promise<void>;
  onFechar: () => void;
}) {
  const { categoria, dados, onSalvar, onFechar } = props;
  const id = useId();
  const { mes, orcamentos } = dados;
  const vigente = limiteNoMes(orcamentos, categoria.id, mes);
  const limite = vigente?.limiteCentavos ?? null;
  const proximo = proximoLimite(orcamentos, categoria.id, mes);
  const media = mediaDeGasto(dados.lancamentos, categoria.id, mes);
  const doMes = dados.lancamentos.filter((lancamento) => mesDe(lancamento.data) === mes);
  const [linha] = orcamentoDasCategorias(doMes, [], mes, [categoria]);

  const [valor, setValor] = useState(limite === null ? "" : valorNoCampo(limite));
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function salvar(limiteCentavos: number | null) {
    setOcupado(true);
    setErro(null);
    try {
      await onSalvar(limiteCentavos);
    } catch (falha) {
      setErro(mensagemDoErro(falha));
      setOcupado(false);
    }
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    const centavos = lerValorDigitado(valor);
    if (centavos === null) return setErro("Escreva o limite como 1500 ou 1.500,00.");
    void salvar(centavos);
  }

  // Até quando vale o que se define agora
  const ate = proximo
    ? proximo.mes === mesSeguinte(mes)
      ? `Vale só em ${nomeDoMes(mes)}: em ${soOMes(proximo.mes)}, já tem outro limite definido.`
      : `Vale de ${nomeDoMes(mes)} a ${nomeDoMes(mesAnterior(proximo.mes))}: em ${nomeDoMes(proximo.mes)}, já tem outro limite definido.`
    : `Vale de ${nomeDoMes(mes)} em diante, até alguém mudar.`;

  return (
    <Folha tituloId={`${id}-titulo`} ocupado={ocupado} onFechar={onFechar}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),1rem)]">
        <div className="flex items-center justify-between gap-3">
          <h2 id={`${id}-titulo`} className="text-lg font-semibold">
            Limite de {categoria.nome}
          </h2>
          <button type="button" className={`${botaoDiscreto} -mr-3`} onClick={onFechar} disabled={ocupado}>
            Fechar
          </button>
        </div>

        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Em {soOMes(mes)}: {formatarReais(linha.gastoCentavos)} gastos
          {linha.previstoCentavos > 0 && `, e ${formatarReais(linha.previstoCentavos)} ainda a pagar`}.
          {vigente && vigente.mes !== mes && limite !== null && ` O limite de agora foi definido em ${nomeDoMes(vigente.mes)}.`}
        </p>

        <Campo id={`${id}-valor`} rotulo="Limite por mês (R$)">
          <input
            id={`${id}-valor`}
            className={`${campo} tabular-nums`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            value={valor}
            aria-invalid={erro !== null}
            aria-describedby={`${id}-ate${erro ? ` ${id}-erro` : ""}`}
            onChange={(evento) => setValor(evento.target.value)}
          />
        </Campo>

        {media && media.mediaCentavos > 0 && (
          <div className="-mt-2 flex items-center justify-between gap-3 text-sm text-zinc-600 dark:text-zinc-400">
            <p>
              {media.meses.length === 1
                ? `Em ${soOMes(media.meses[0])}: ${formatarReais(media.mediaCentavos)}.`
                : `Média dos ${media.meses.length} meses anteriores: ${formatarReais(media.mediaCentavos)}.`}
            </p>
            <button
              type="button"
              className={`${botaoDiscreto} -mr-3 shrink-0`}
              onClick={() => setValor(valorNoCampo(media.mediaCentavos))}
            >
              Usar
            </button>
          </div>
        )}

        <p id={`${id}-ate`} className="text-sm text-zinc-600 dark:text-zinc-400">
          {ate}
        </p>

        {erro && (
          <p id={`${id}-erro`} role="alert" className="text-sm text-red-700 dark:text-red-400">
            {erro}
          </p>
        )}

        <div className={`flex items-center gap-3 pt-1 ${limite !== null ? "justify-between" : "justify-end"}`}>
          {limite !== null && (
            <button type="button" className={`${botaoPerigo} -ml-3`} disabled={ocupado} onClick={() => void salvar(null)}>
              Tirar o limite
            </button>
          )}
          <button type="submit" className={botaoPrincipal} disabled={ocupado}>
            {ocupado ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </form>
    </Folha>
  );
}

// --- Metas --------------------------------------------------------------------

function MetasDeEconomia(props: {
  dados: Dados;
  onCriar: (nova: NovaMeta) => Promise<void>;
  onEditar: (meta: Meta) => void;
  onMovimentar: (meta: Meta, tipo: "guardar" | "tirar") => void;
}) {
  const { dados, onCriar, onEditar, onMovimentar } = props;

  return (
    <section aria-labelledby="metas-de-economia" className="flex flex-col gap-3">
      <h3 id="metas-de-economia" className="text-sm font-medium text-zinc-500">
        Metas de economia
      </h3>
      {dados.metas.length === 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Nenhuma meta ainda. A viagem, a reserva de emergência: diga quanto quer juntar e quanto guardar por mês, e a
          meta entra na renda com destino.
        </p>
      )}
      {dados.metas.length > 0 && (
        <ul className="flex flex-col gap-3">
          {dados.metas.map((meta) => (
            <li key={meta.id}>
              <CartaoDaMeta
                meta={meta}
                dados={dados}
                onEditar={() => onEditar(meta)}
                onMovimentar={(tipo) => onMovimentar(meta, tipo)}
              />
            </li>
          ))}
        </ul>
      )}
      <section aria-labelledby="nova-meta" className={`${cartao} mt-2 flex flex-col gap-4`}>
        <h4 id="nova-meta" className="font-medium">
          Nova meta
        </h4>
        <FormularioDaMeta inicial={null} rotulo="Adicionar" onSalvar={onCriar} />
      </section>
    </section>
  );
}

function CartaoDaMeta(props: {
  meta: Meta;
  dados: Dados;
  onEditar: () => void;
  onMovimentar: (tipo: "guardar" | "tirar") => void;
}) {
  const { meta, dados, onEditar, onMovimentar } = props;
  const id = useId();
  const mesDeHoje = mesDe(dados.hoje);
  const progresso = progressoDaMeta(meta, dados.movimentos, mesDeHoje);
  const noMes = guardadoNoMes(meta.id, dados.movimentos, dados.mes);
  const parte = Math.min(Math.max(progresso.guardadoCentavos, 0) / meta.alvoCentavos, 1);
  const emDia = noMes >= meta.porMesCentavos;

  return (
    <article aria-labelledby={`${id}-nome`} className={`${cartao} flex flex-col gap-2`}>
      <div className="flex items-center justify-between gap-3">
        <h4 id={`${id}-nome`} className="min-w-0 truncate font-medium">
          {meta.nome}
        </h4>
        <button type="button" className={`${botaoDiscreto} -my-2 -mr-3 shrink-0`} onClick={onEditar}>
          Editar<span className="sr-only"> {meta.nome}</span>
        </button>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <p>
          <span className="font-medium tabular-nums">{formatarReais(progresso.guardadoCentavos)}</span>
          <span className="text-zinc-600 dark:text-zinc-400"> de {formatarReais(meta.alvoCentavos)}</span>
        </p>
        <p className="shrink-0 text-sm text-zinc-500 tabular-nums">{Math.floor(parte * 100)}%</p>
      </div>
      {/* A meta não é bom nem ruim: a cor neutra, a mesma das barras do gasto por categoria */}
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
        {parte > 0 && (
          <div
            className="h-full rounded-r-full bg-[#257de0] dark:bg-[#338ced]"
            style={{ width: `max(4px, ${parte * 100}%)` }}
          />
        )}
      </div>
      {progresso.alcancada ? (
        <p className="flex items-start gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          <IconeDaSituacao situacao="ok" className="mt-0.5 size-4 shrink-0" />
          Chegou lá!
        </p>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Faltam {formatarReais(progresso.faltaCentavos)}. Guardando {formatarReais(meta.porMesCentavos)} por mês, chega lá
          em {nomeDoMes(progresso.chegaEm!)}.
        </p>
      )}
      {meta.desde <= dados.mes && (
        <p
          className={`flex items-start gap-1.5 text-sm ${
            emDia ? "text-emerald-700 dark:text-emerald-400" : "text-zinc-600 dark:text-zinc-400"
          }`}
        >
          {emDia && <IconeDaSituacao situacao="ok" className="mt-0.5 size-4 shrink-0" />}
          {noMes > 0
            ? `Em ${soOMes(dados.mes)}: guardou ${formatarReais(noMes)} de ${formatarReais(meta.porMesCentavos)}.`
            : noMes < 0
              ? `Em ${soOMes(dados.mes)}: saíram ${formatarReais(-noMes)}.`
              : `Em ${soOMes(dados.mes)}: nada guardado ainda.`}
        </p>
      )}
      <div className="mt-1 flex gap-2">
        <button type="button" className={botaoPrincipal} onClick={() => onMovimentar("guardar")}>
          Guardar<span className="sr-only"> em {meta.nome}</span>
        </button>
        {progresso.guardadoCentavos > 0 && (
          <button type="button" className={botaoDiscreto} onClick={() => onMovimentar("tirar")}>
            Tirar<span className="sr-only"> de {meta.nome}</span>
          </button>
        )}
      </div>
    </article>
  );
}

function FolhaDoMovimento(props: {
  tipo: "guardar" | "tirar";
  meta: Meta;
  dados: Dados;
  onSalvar: (valorCentavos: number, data: string) => Promise<void>;
  onFechar: () => void;
}) {
  const { tipo, meta, dados, onSalvar, onFechar } = props;
  const id = useId();
  const progresso = progressoDaMeta(meta, dados.movimentos, mesDe(dados.hoje));
  // Guardar: o que falta do mês de hoje (ou o "por mês"), sem passar do que falta na meta
  const sugestao =
    tipo === "guardar"
      ? Math.min(
          Math.max(meta.porMesCentavos - guardadoNoMes(meta.id, dados.movimentos, mesDe(dados.hoje)), 0) ||
            meta.porMesCentavos,
          progresso.faltaCentavos || meta.porMesCentavos,
        )
      : null;

  const [valor, setValor] = useState(sugestao === null ? "" : valorNoCampo(sugestao));
  const [data, setData] = useState(dados.hoje);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const centavos = lerValorDigitado(valor);
    if (centavos === null) return setErro("Escreva o valor como 500 ou 500,00.");
    if (tipo === "tirar" && centavos > progresso.guardadoCentavos) {
      return setErro(`Na meta só tem ${formatarReais(progresso.guardadoCentavos)}.`);
    }
    if (!data) return setErro("Escolha o dia.");
    setOcupado(true);
    setErro(null);
    try {
      await onSalvar(centavos, data);
    } catch (falha) {
      setErro(mensagemDoErro(falha));
      setOcupado(false);
    }
  }

  return (
    <Folha tituloId={`${id}-titulo`} ocupado={ocupado} onFechar={onFechar}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),1rem)]">
        <div className="flex items-center justify-between gap-3">
          <h2 id={`${id}-titulo`} className="text-lg font-semibold">
            {tipo === "guardar" ? `Guardar em ${meta.nome}` : `Tirar de ${meta.nome}`}
          </h2>
          <button type="button" className={`${botaoDiscreto} -mr-3`} onClick={onFechar} disabled={ocupado}>
            Fechar
          </button>
        </div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {tipo === "guardar"
            ? "O dinheiro continua onde você guarda (a poupança, a conta): aqui fica só a conta de quanto já foi."
            : `Na meta tem ${formatarReais(progresso.guardadoCentavos)}. Tirar diminui o guardado, e a meta volta a pedir.`}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Campo id={`${id}-valor`} rotulo="Valor (R$)">
            <input
              id={`${id}-valor`}
              className={`${campo} tabular-nums`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              value={valor}
              aria-invalid={erro !== null}
              aria-describedby={erro ? `${id}-erro` : undefined}
              onChange={(evento) => setValor(evento.target.value)}
            />
          </Campo>
          <Campo id={`${id}-dia`} rotulo="Dia">
            <input
              id={`${id}-dia`}
              type="date"
              className={campo}
              value={data}
              max={dados.hoje}
              onChange={(evento) => setData(evento.target.value)}
            />
          </Campo>
        </div>
        {erro && (
          <p id={`${id}-erro`} role="alert" className="text-sm text-red-700 dark:text-red-400">
            {erro}
          </p>
        )}
        <div className="flex justify-end pt-1">
          <button type="submit" className={botaoPrincipal} disabled={ocupado}>
            {ocupado ? "Salvando…" : tipo === "guardar" ? "Guardar" : "Tirar"}
          </button>
        </div>
      </form>
    </Folha>
  );
}

function FolhaDaMeta(props: {
  meta: Meta;
  onSalvar: (mudancas: AlteracaoMeta) => Promise<void>;
  onExcluir: () => Promise<void>;
  onFechar: () => void;
}) {
  const { meta, onSalvar, onExcluir, onFechar } = props;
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

  async function salvar(editada: NovaMeta) {
    const mudancas: AlteracaoMeta = {};
    for (const campo of ["nome", "alvoCentavos", "porMesCentavos"] as const) {
      if (editada[campo] !== meta[campo]) Object.assign(mudancas, { [campo]: editada[campo] });
    }
    await onSalvar(mudancas);
  }

  return (
    <Folha tituloId={`${id}-titulo`} ocupado={ocupado} onFechar={onFechar}>
      <div className="flex flex-col gap-4 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),1rem)]">
        <div className="flex items-center justify-between gap-3">
          <h2 id={`${id}-titulo`} className="text-lg font-semibold">
            Editar meta
          </h2>
          <button type="button" className={`${botaoDiscreto} -mr-3`} onClick={onFechar} disabled={ocupado}>
            Fechar
          </button>
        </div>
        <FormularioDaMeta
          inicial={meta}
          rotulo="Salvar"
          onSalvar={salvar}
          extra={
            !confirmando && (
              <button type="button" className={`${botaoPerigo} -ml-3`} disabled={ocupado} onClick={() => setConfirmando(true)}>
                Excluir
              </button>
            )
          }
        />
        {confirmando && (
          <div className="flex flex-col gap-3 rounded-lg bg-red-50 p-3 text-sm dark:bg-red-950/40">
            <p>
              Excluir {meta.nome}? A conta do que foi guardado nela sai junto (o dinheiro continua onde está, é claro).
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

/** O formulário de uma meta: nova (inicial nulo) ou para editar. */
function FormularioDaMeta(props: {
  inicial: Meta | null;
  rotulo: string;
  onSalvar: (dados: NovaMeta) => Promise<void>;
  extra?: ReactNode;
}) {
  const { inicial, rotulo, onSalvar, extra } = props;
  const id = useId();
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const [alvo, setAlvo] = useState(inicial ? valorNoCampo(inicial.alvoCentavos) : "");
  const [porMes, setPorMes] = useState(inicial ? valorNoCampo(inicial.porMesCentavos) : "");
  const [erro, setErro] = useState<{ campo: "nome" | "alvo" | "porMes" | null; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const alvoCentavos = lerValorDigitado(alvo);
    const porMesCentavos = lerValorDigitado(porMes);
    if (!nome.trim()) return setErro({ campo: "nome", texto: "Dê um nome à meta, como viagem ou reserva de emergência." });
    if (alvoCentavos === null) return setErro({ campo: "alvo", texto: "Escreva quanto quer juntar, como 6000 ou 6.000,00." });
    if (porMesCentavos === null) {
      return setErro({ campo: "porMes", texto: "Escreva quanto guardar por mês, como 500 ou 500,00." });
    }

    setEnviando(true);
    setErro(null);
    try {
      await onSalvar({ nome: nome.trim(), alvoCentavos, porMesCentavos });
      if (!inicial) {
        setNome("");
        setAlvo("");
        setPorMes("");
      }
    } catch (falha) {
      setErro({ campo: null, texto: mensagemDoErro(falha) });
    } finally {
      setEnviando(false);
    }
  }

  const invalido = (campo: "nome" | "alvo" | "porMes") => erro?.campo === campo;
  const descritoPeloErro = (campo: "nome" | "alvo" | "porMes") => (invalido(campo) ? `${id}-erro` : undefined);

  return (
    <form onSubmit={salvar} noValidate className="flex flex-col gap-4">
      <Campo id={`${id}-nome`} rotulo="Nome">
        <input
          id={`${id}-nome`}
          className={campo}
          maxLength={60}
          autoComplete="off"
          placeholder="Viagem de julho"
          value={nome}
          aria-invalid={invalido("nome")}
          aria-describedby={descritoPeloErro("nome")}
          onChange={(evento) => setNome(evento.target.value)}
        />
      </Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo id={`${id}-alvo`} rotulo="Quanto juntar (R$)">
          <input
            id={`${id}-alvo`}
            className={`${campo} tabular-nums`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="6.000,00"
            value={alvo}
            aria-invalid={invalido("alvo")}
            aria-describedby={descritoPeloErro("alvo")}
            onChange={(evento) => setAlvo(evento.target.value)}
          />
        </Campo>
        <Campo id={`${id}-por-mes`} rotulo="Por mês (R$)">
          <input
            id={`${id}-por-mes`}
            className={`${campo} tabular-nums`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="500,00"
            value={porMes}
            aria-invalid={invalido("porMes")}
            aria-describedby={descritoPeloErro("porMes")}
            onChange={(evento) => setPorMes(evento.target.value)}
          />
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
