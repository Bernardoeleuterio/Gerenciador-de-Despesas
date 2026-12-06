"use client";

import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { AvisoDesfazer, type Aviso } from "@/componentes/aviso-desfazer";
import { AvisoSemFamilia } from "@/componentes/aviso-sem-familia";
import { BotaoSair } from "@/componentes/botao-sair";
import { mensagemDoErro, semFamilia } from "@/componentes/erros";
import { botaoDiscreto } from "@/componentes/estilos";
import { fraseDoAlerta } from "@/componentes/orcamento";
import { SetaDoMes } from "@/componentes/seta-do-mes";
import {
  obterRepositorio,
  restaurarDadosDeExemplo,
  type AlteracaoDasParcelas,
  type AlteracaoLancamento,
  type Categoria,
  type Conta,
  type Familia,
  type Lancamento,
  type Membro,
  type NovoLancamento,
  type Orcamento,
  type Recorrencia,
  type Regra,
  type TipoLancamento,
} from "@/lib/dados";
import { dividirEmParcelas } from "@/lib/cartao";
import { eTempoDoResumo, fecharOMes, periodoDoFechamento, type Fechamento } from "@/lib/fechamento";
import { comMaiuscula, formatarReais, nomeDoMes } from "@/lib/formato";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido";
import { mesAnterior, mesDe, mesSeguinte } from "@/lib/meses";
import { MODO } from "@/lib/modo";
import { alertaDoOrcamento, limitesNoMes } from "@/lib/orcamento";
import { projetarMesSimples } from "@/lib/previsao";
import { ContasDoMes } from "./contas-do-mes";
import { Doca } from "./doca";
import { EditarLancamento } from "./editar-lancamento";
import { FechamentoDoMes, guardarResumoFechado, resumoFechado } from "./fechamento-do-mes";
import { colocarNaLista, comoEra } from "./lista";
import { ListaDoMes } from "./lista-do-mes";
import { OrcamentoDoMes } from "./orcamento-do-mes";
import { ResumoDoMes } from "./resumo-do-mes";

interface Dados {
  hoje: string;
  familia: Familia;
  eu: Membro;
  membros: Membro[];
  categorias: Categoria[];
  contas: Conta[];
  regras: Regra[];
  /** Os limites das categorias, de todos os meses. */
  orcamentos: Orcamento[];
  /** As contas fixas: o ritmo do orçamento conta cada uma inteira, a partir do vencimento. */
  recorrencias: Recorrencia[];
  /** A última conta usada neste aparelho: a conta de sempre. */
  contaPadraoId: string | null;
  /** O mês na tela, `AAAA-MM`. */
  mes: string;
  /** Os lançamentos do mês na tela. */
  lancamentos: Lancamento[];
  /** Buscando os lançamentos do mês: enquanto isso, a tela mostra os de antes, apagados. */
  buscando: boolean;
  /** O resumo do mês que fechou, nos primeiros dias do mês novo; nulo fora deles, ou se alguém fechou aqui. */
  fechamento: Fechamento | null;
}

type Estado =
  | { tipo: "carregando" }
  | { tipo: "pronto"; dados: Dados }
  | { tipo: "sem-familia" }
  | { tipo: "falhou"; mensagem: string };

// Uma conveniência deste aparelho, não um dado da família: fica no navegador
const CHAVE_ULTIMA_CONTA = "gerenciador-de-despesas:ultima-conta";

function lerUltimaConta(): string | null {
  try {
    return window.localStorage.getItem(CHAVE_ULTIMA_CONTA);
  } catch {
    return null;
  }
}

function guardarUltimaConta(contaId: string): void {
  try {
    window.localStorage.setItem(CHAVE_ULTIMA_CONTA, contaId);
  } catch {
    // Navegador sem armazenamento: só perde a conta de sempre
  }
}

/** O aviso fala do que foi lançado: "Gasto salvo.", "Receita salva.", "Conta paga.". */
const AVISOS: Record<
  TipoLancamento,
  Record<"salvo" | "desfeito" | "excluido" | "movido" | "paga" | "previstoExcluido", string>
> = {
  despesa: {
    salvo: "Gasto salvo",
    desfeito: "Gasto desfeito",
    excluido: "Gasto excluído",
    movido: "Gasto movido",
    paga: "Conta paga",
    previstoExcluido: "Conta prevista excluída",
  },
  receita: {
    salvo: "Receita salva",
    desfeito: "Receita desfeita",
    excluido: "Receita excluída",
    movido: "Receita movida",
    paga: "Receita recebida",
    previstoExcluido: "Receita prevista excluída",
  },
};

/** Para criar de novo um lançamento excluído (o "desfazer" da exclusão). */
function comoNovo(lancamento: Lancamento): NovoLancamento {
  return {
    tipo: lancamento.tipo,
    valorCentavos: lancamento.valorCentavos,
    data: lancamento.data,
    descricao: lancamento.descricao,
    categoriaId: lancamento.categoriaId,
    contaId: lancamento.contaId,
    pagoPor: lancamento.pagoPor,
    status: lancamento.status,
    tags: lancamento.tags,
  };
}

/** As parcelas que caem no mês na tela entram na lista; as outras moram nos meses delas. */
function colocarVariasNaLista(lista: readonly Lancamento[], novos: Lancamento[], mes: string): Lancamento[] {
  return novos.reduce<Lancamento[]>((atual, lancamento) => colocarNaLista(atual, lancamento, mes), [...lista]);
}

/** O que muda junto na compra inteira, de volta ao que a parcela era (o "desfazer"). */
function comoEraACompra(original: Lancamento, mudancas: AlteracaoDasParcelas): AlteracaoDasParcelas {
  const antes: AlteracaoDasParcelas = {};
  for (const campo of ["descricao", "categoriaId", "contaId", "pagoPor", "tags"] as const) {
    if (mudancas[campo] !== undefined) Object.assign(antes, { [campo]: original[campo] });
  }
  return antes;
}

/**
 * O aviso do orçamento de uma mudança no mês: a categoria que, com ela, chegou
 * a 80% do limite ou passou dele. Sem nada disso, nada.
 */
function avisoDoOrcamento(
  antes: readonly Lancamento[],
  depois: readonly Lancamento[],
  mes: string,
  dados: Pick<Dados, "orcamentos" | "categorias">,
): Aviso["alerta"] {
  const alerta = alertaDoOrcamento(antes, depois, limitesNoMes(dados.orcamentos, mes));
  if (!alerta) return undefined;
  const nome = dados.categorias.find((categoria) => categoria.id === alerta.categoriaId)?.nome ?? "A categoria";
  return {
    situacao: alerta.situacao,
    texto: fraseDoAlerta(nome, alerta.gastoCentavos, alerta.limiteCentavos, alerta.situacao),
  };
}

/**
 * As contas fixas do mês aparecem sozinhas: a primeira abertura do app no mês
 * cria os previstos. Se não der (sem rede), a tela abre mesmo assim, e a
 * próxima abertura tenta de novo.
 */
async function gerarPrevistos(): Promise<void> {
  try {
    await (await obterRepositorio()).gerarPrevistos();
  } catch {
    // fica para a próxima
  }
}

/**
 * Os lançamentos do resumo do dia 1 — o mês que fechou e o anterior a ele —,
 * se ainda é tempo dele e ninguém o fechou neste aparelho. Sem rede, a tela
 * abre sem o resumo.
 */
async function lancamentosDoFechamento(hoje: string): Promise<Lancamento[] | null> {
  const mes = mesDe(hoje);
  if (!eTempoDoResumo(hoje) || resumoFechado(mesAnterior(mes))) return null;
  try {
    const { de, ate } = periodoDoFechamento(mes);
    return await (await obterRepositorio()).lancamentosEntre(de, ate);
  } catch {
    return null;
  }
}

async function carregar(): Promise<Dados> {
  const repo = await obterRepositorio();
  const hoje = hojeEmSaoPaulo();
  const mes = mesDe(hoje);
  await gerarPrevistos();
  const [familia, eu, membros, categorias, contas, regras, orcamentos, recorrencias, lancamentos, doFechamento] =
    await Promise.all([
      repo.familia(),
      repo.euMesmo(),
      repo.membros(),
      repo.categorias(),
      repo.contas(),
      repo.regras(),
      repo.orcamentos(),
      repo.recorrencias(),
      repo.lancamentosDoMes(mes),
      lancamentosDoFechamento(hoje),
    ]);
  const ultima = lerUltimaConta();
  return {
    hoje,
    familia,
    eu,
    membros,
    categorias,
    contas,
    regras,
    orcamentos,
    recorrencias,
    contaPadraoId: contas.some((conta) => conta.id === ultima) ? ultima : null,
    mes,
    lancamentos,
    buscando: false,
    fechamento: doFechamento ? fecharOMes(doFechamento, recorrencias, mes) : null,
  };
}

/** A tela do dia a dia: o mês em números, a lista dia a dia e o campo de lançamento embaixo. */
export function TelaInicial() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [recente, setRecente] = useState<string | null>(null);
  const [editando, setEditando] = useState<Lancamento | null>(null);
  // Cada mudança feita nesta tela conta uma versão: uma busca que começou antes
  // dela chega com a lista velha, e é refeita
  const versao = useRef(0);
  // O que está na tela agora, para quem salva comparar o mês antes e depois (o aviso do orçamento)
  const dadosNaTela = useRef<Dados | null>(null);
  useEffect(() => {
    dadosNaTela.current = estado.tipo === "pronto" ? estado.dados : null;
  });

  useEffect(() => {
    let ativo = true;
    carregar().then(
      (dados) => ativo && setEstado({ tipo: "pronto", dados }),
      (erro: unknown) =>
        ativo &&
        setEstado(semFamilia(erro) ? { tipo: "sem-familia" } : { tipo: "falhou", mensagem: mensagemDoErro(erro) }),
    );
    return () => {
      ativo = false;
    };
  }, []);

  const mudarDados = useCallback((mudar: (dados: Dados) => Dados) => {
    setEstado((atual) => (atual.tipo === "pronto" ? { tipo: "pronto", dados: mudar(atual.dados) } : atual));
  }, []);

  /** Uma mudança feita aqui, já confirmada pelo repositório. */
  const mudarAqui = useCallback(
    (mudar: (dados: Dados) => Dados) => {
      versao.current += 1;
      mudarDados(mudar);
    },
    [mudarDados],
  );

  /** Busca os lançamentos do mês e põe na tela — se a tela ainda estiver nele. */
  const buscarMes = useCallback(
    async (mes: string) => {
      const repo = await obterRepositorio();
      for (;;) {
        const antes = versao.current;
        const lancamentos = await repo.lancamentosDoMes(mes);
        if (versao.current !== antes) continue; // algo mudou aqui no meio do caminho: busca de novo
        mudarDados((dados) => (dados.mes === mes ? { ...dados, lancamentos, buscando: false } : dados));
        return;
      }
    },
    [mudarDados],
  );

  const irParaMes = useCallback(
    (de: string, para: string) => {
      setRecente(null);
      mudarDados((dados) => ({ ...dados, mes: para, buscando: true }));
      buscarMes(para).catch((erro: unknown) => {
        // Não deu para buscar: volta para o mês que estava (e que ainda está na lista)
        mudarDados((dados) => (dados.mes === para ? { ...dados, mes: de, buscando: false } : dados));
        setAviso({ chave: `mes-${para}-${Date.now()}`, texto: mensagemDoErro(erro) });
      });
    },
    [mudarDados, buscarMes],
  );

  // ---------------------------------------------------------------------------
  // O que muda em outro lugar: outra pessoa, outra aba, o dia que virou
  // ---------------------------------------------------------------------------

  const buscarDeNovo = useEffectEvent(() => {
    if (estado.tipo !== "pronto") return;
    // Sem rede, fica o que está na tela; a próxima volta ao app tenta de novo
    buscarMes(estado.dados.mes).catch(() => {});
  });

  const voltouParaOApp = useEffectEvent(() => {
    if (estado.tipo !== "pronto") return;
    const { dados } = estado;
    const hoje = hojeEmSaoPaulo();
    if (hoje === dados.hoje) return buscarDeNovo();

    // O dia virou com o app aberto: quem olhava o mês de hoje vai para o mês
    // novo — e, se o mês virou, as contas fixas dele aparecem antes
    const mes = dados.mes === mesDe(dados.hoje) ? mesDe(hoje) : dados.mes;
    mudarDados((atual) => ({ ...atual, hoje, mes, buscando: true }));
    const virouOMes = mesDe(hoje) !== mesDe(dados.hoje);
    (virouOMes ? gerarPrevistos() : Promise.resolve())
      .then(() => buscarMes(mes))
      .catch(() => {
        mudarDados((atual) => (atual.mes === mes ? { ...atual, mes: dados.mes, buscando: false } : atual));
      });
    // No mês novo, o resumo do que fechou aparece sozinho — também com o app aberto
    if (virouOMes) {
      lancamentosDoFechamento(hoje).then((doFechamento) =>
        mudarDados((atual) => ({
          ...atual,
          fechamento: doFechamento ? fecharOMes(doFechamento, atual.recorrencias, mesDe(hoje)) : null,
        })),
      );
    }
  });

  const pronto = estado.tipo === "pronto";
  useEffect(() => {
    if (!pronto) return;
    let ativo = true;
    let pararDeObservar = () => {};
    let relogio: number | undefined;

    // Avisos em sequência (uma importação, vários cliques) viram uma busca só
    const aoMudar = () => {
      window.clearTimeout(relogio);
      relogio = window.setTimeout(() => buscarDeNovo(), 250);
    };
    obterRepositorio().then(
      (repo) => {
        if (ativo) pararDeObservar = repo.observarLancamentos(aoMudar);
      },
      () => {},
    );

    // Celular dormiu, app em segundo plano: ao voltar, confere o que mudou
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === "visible") voltouParaOApp();
    };
    document.addEventListener("visibilitychange", aoMudarVisibilidade);

    return () => {
      ativo = false;
      pararDeObservar();
      window.clearTimeout(relogio);
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
    };
  }, [pronto]);

  // ---------------------------------------------------------------------------
  // Lançar, alterar, excluir — e desfazer cada um
  // ---------------------------------------------------------------------------

  const desfazerCriacao = useCallback(
    async (criado: Lancamento) => {
      try {
        await (await obterRepositorio()).excluirLancamento(criado.id);
        mudarAqui((dados) => ({ ...dados, lancamentos: dados.lancamentos.filter((l) => l.id !== criado.id) }));
        setAviso({ chave: `${criado.id}-desfeito`, texto: `${AVISOS[criado.tipo].desfeito}.` });
      } catch (erro) {
        setAviso({ chave: `${criado.id}-erro`, texto: mensagemDoErro(erro) });
      }
    },
    [mudarAqui],
  );

  const desfazerAlteracao = useCallback(
    async (original: Lancamento, mudancas: AlteracaoLancamento) => {
      try {
        const desfeito = await (await obterRepositorio()).alterarLancamento(original.id, comoEra(original, mudancas));
        mudarAqui((dados) => ({ ...dados, lancamentos: colocarNaLista(dados.lancamentos, desfeito, dados.mes) }));
        setRecente(desfeito.id);
        setAviso({ chave: `${original.id}-voltou-${Date.now()}`, texto: "Alteração desfeita." });
      } catch (erro) {
        setAviso({ chave: `${original.id}-erro-${Date.now()}`, texto: mensagemDoErro(erro) });
      }
    },
    [mudarAqui],
  );

  const desfazerExclusao = useCallback(
    async (excluido: Lancamento) => {
      try {
        // Volta com os mesmos dados (e outro id)
        const devolvido = await (await obterRepositorio()).criarLancamento(comoNovo(excluido));
        mudarAqui((dados) => ({ ...dados, lancamentos: colocarNaLista(dados.lancamentos, devolvido, dados.mes) }));
        setRecente(devolvido.id);
        setAviso({ chave: `${devolvido.id}-devolvido`, texto: "Exclusão desfeita." });
      } catch (erro) {
        setAviso({ chave: `${excluido.id}-erro-${Date.now()}`, texto: mensagemDoErro(erro) });
      }
    },
    [mudarAqui],
  );

  const desfazerCompra = useCallback(
    async (parcelas: Lancamento[]) => {
      try {
        await (await obterRepositorio()).excluirParcelas(parcelas[0].parcela!.parcelamentoId);
        const ids = new Set(parcelas.map((parcela) => parcela.id));
        mudarAqui((dados) => ({ ...dados, lancamentos: dados.lancamentos.filter((l) => !ids.has(l.id)) }));
        setAviso({ chave: `${parcelas[0].id}-desfeita`, texto: "Compra desfeita." });
      } catch (erro) {
        setAviso({ chave: `${parcelas[0].id}-erro`, texto: mensagemDoErro(erro) });
      }
    },
    [mudarAqui],
  );

  const desfazerExclusaoDaCompra = useCallback(
    async (excluidas: Lancamento[]) => {
      try {
        // Voltam as mesmas parcelas, numa compra nova (outros ids)
        const devolvidas = await (await obterRepositorio()).criarParcelas(excluidas.map(comoNovo));
        mudarAqui((dados) => ({ ...dados, lancamentos: colocarVariasNaLista(dados.lancamentos, devolvidas, dados.mes) }));
        setAviso({ chave: `${devolvidas[0].id}-devolvida`, texto: "Exclusão desfeita." });
      } catch (erro) {
        setAviso({ chave: `${excluidas[0].id}-erro-${Date.now()}`, texto: mensagemDoErro(erro) });
      }
    },
    [mudarAqui],
  );

  const mesNaTela = estado.tipo === "pronto" ? estado.dados.mes : null;

  /**
   * O aviso do orçamento do que acabou de entrar no mês `mes`. É o da tela? A
   * conta sai da lista dela. É outro (o "ontem" do dia 1º)? Busca o mês.
   */
  const alertaDoQueEntrou = useCallback(async (novos: Lancamento[], mes: string): Promise<Aviso["alerta"]> => {
    const atual = dadosNaTela.current;
    if (!atual || limitesNoMes(atual.orcamentos, mes).size === 0) return undefined;
    const ids = new Set(novos.map((lancamento) => lancamento.id));
    try {
      const depois =
        mes === atual.mes
          ? colocarVariasNaLista(atual.lancamentos, novos, mes)
          : await (await obterRepositorio()).lancamentosDoMes(mes);
      return avisoDoOrcamento(
        depois.filter((lancamento) => !ids.has(lancamento.id)),
        depois,
        mes,
        atual,
      );
    } catch {
      return undefined; // sem rede para conferir: fica sem o aviso, e o gasto está salvo
    }
  }, []);

  /** O aviso do orçamento de uma mudança no mês da tela (editar, marcar como paga). */
  const alertaNaTela = useCallback((alterados: Lancamento[]): Aviso["alerta"] => {
    const atual = dadosNaTela.current;
    if (!atual) return undefined;
    return avisoDoOrcamento(
      atual.lancamentos,
      colocarVariasNaLista(atual.lancamentos, alterados, atual.mes),
      atual.mes,
      atual,
    );
  }, []);

  const salvar = useCallback(
    async (novo: NovoLancamento, parcelas: number) => {
      // A conta de sempre é a de onde sai o dinheiro: a de uma receita não conta
      const contaDeGasto = novo.tipo === "despesa" ? novo.contaId : null;
      if (contaDeGasto) guardarUltimaConta(contaDeGasto);

      if (parcelas > 1) {
        // A compra parcelada: uma parcela por mês, a primeira no dia da compra
        const divididas = dividirEmParcelas(novo.valorCentavos, parcelas, novo.data);
        const criadas = await (await obterRepositorio()).criarParcelas(
          divididas.map((parcela) => ({ ...novo, valorCentavos: parcela.valorCentavos, data: parcela.data })),
        );
        const alerta = await alertaDoQueEntrou([criadas[0]], mesDe(criadas[0].data));
        mudarAqui((dados) => ({
          ...dados,
          contaPadraoId: contaDeGasto ?? dados.contaPadraoId,
          lancamentos: colocarVariasNaLista(dados.lancamentos, criadas, dados.mes),
        }));
        setRecente(criadas[0].id);
        const mes = mesDe(criadas[0].data);
        const quanto = `${parcelas}x de ${formatarReais(divididas[parcelas - 1].valorCentavos)}`;
        setAviso({
          chave: criadas[0].id,
          texto: mes === mesNaTela ? `Compra salva em ${quanto}.` : `Compra salva em ${quanto}, a partir de ${nomeDoMes(mes)}.`,
          desfazer: () => void desfazerCompra(criadas),
          alerta,
        });
        return;
      }

      const criado = await (await obterRepositorio()).criarLancamento(novo);
      const alerta = await alertaDoQueEntrou([criado], mesDe(criado.data));
      mudarAqui((dados) => ({
        ...dados,
        contaPadraoId: contaDeGasto ?? dados.contaPadraoId,
        lancamentos: colocarNaLista(dados.lancamentos, criado, dados.mes),
      }));
      setRecente(criado.id);
      const mes = mesDe(criado.data);
      const salvo = AVISOS[criado.tipo].salvo;
      setAviso({
        chave: criado.id,
        texto: mes === mesNaTela ? `${salvo}.` : `${salvo} em ${nomeDoMes(mes)}.`,
        desfazer: () => void desfazerCriacao(criado),
        alerta,
      });
    },
    [mudarAqui, mesNaTela, desfazerCriacao, desfazerCompra, alertaDoQueEntrou],
  );

  const desfazerAlteracaoDaCompra = useCallback(
    async (original: Lancamento, mudancas: AlteracaoLancamento, daCompra: AlteracaoDasParcelas) => {
      try {
        const repo = await obterRepositorio();
        const parcelas = await repo.alterarParcelas(original.parcela!.parcelamentoId, comoEraACompra(original, daCompra));
        const desfeito =
          Object.keys(mudancas).length > 0 ? [await repo.alterarLancamento(original.id, comoEra(original, mudancas))] : [];
        mudarAqui((dados) => ({
          ...dados,
          lancamentos: colocarVariasNaLista(dados.lancamentos, [...parcelas, ...desfeito], dados.mes),
        }));
        setRecente(original.id);
        setAviso({ chave: `${original.id}-voltou-${Date.now()}`, texto: "Alteração desfeita." });
      } catch (erro) {
        setAviso({ chave: `${original.id}-erro-${Date.now()}`, texto: mensagemDoErro(erro) });
      }
    },
    [mudarAqui],
  );

  /** A compra inteira: o que muda em todas as parcelas, e o que muda só nesta. */
  const alterarCompra = useCallback(
    async (original: Lancamento, mudancas: AlteracaoLancamento, daCompra: AlteracaoDasParcelas) => {
      const repo = await obterRepositorio();
      const parcelas = await repo.alterarParcelas(original.parcela!.parcelamentoId, daCompra);
      const desta = Object.keys(mudancas).length > 0 ? [await repo.alterarLancamento(original.id, mudancas)] : [];
      const alerta = alertaNaTela([...parcelas, ...desta]);
      mudarAqui((dados) => ({
        ...dados,
        lancamentos: colocarVariasNaLista(dados.lancamentos, [...parcelas, ...desta], dados.mes),
      }));
      setEditando(null);
      setRecente(original.id);
      setAviso({
        chave: `${original.id}-${Date.now()}`,
        texto: `Alteração salva nas ${parcelas.length} parcelas.`,
        desfazer: () => void desfazerAlteracaoDaCompra(original, mudancas, daCompra),
        alerta,
      });
    },
    [mudarAqui, desfazerAlteracaoDaCompra, alertaNaTela],
  );

  const alterar = useCallback(
    async (original: Lancamento, mudancas: AlteracaoLancamento, daCompra?: AlteracaoDasParcelas) => {
      if (original.parcela && daCompra && Object.keys(daCompra).length > 0) {
        return alterarCompra(original, mudancas, daCompra);
      }
      const alterado = await (await obterRepositorio()).alterarLancamento(original.id, mudancas);
      const alerta = alertaNaTela([alterado]);
      mudarAqui((dados) => ({ ...dados, lancamentos: colocarNaLista(dados.lancamentos, alterado, dados.mes) }));
      setEditando(null);
      setRecente(alterado.id);
      const mes = mesDe(alterado.data);
      const mesmoMes = mes === mesDe(original.data);
      const pagou = original.status === "previsto" && alterado.status === "pago";
      const { paga, movido } = AVISOS[alterado.tipo];
      setAviso({
        chave: `${alterado.id}-${Date.now()}`,
        texto: pagou
          ? mesmoMes
            ? `${paga}.`
            : `${paga} em ${nomeDoMes(mes)}.`
          : mesmoMes
            ? "Alteração salva."
            : `${movido} para ${nomeDoMes(mes)}.`,
        desfazer: () => void desfazerAlteracao(original, mudancas),
        alerta,
      });
    },
    [mudarAqui, desfazerAlteracao, alterarCompra, alertaNaTela],
  );

  const excluir = useCallback(
    async (lancamento: Lancamento) => {
      await (await obterRepositorio()).excluirLancamento(lancamento.id);
      mudarAqui((dados) => ({ ...dados, lancamentos: dados.lancamentos.filter((l) => l.id !== lancamento.id) }));
      setEditando(null);
      const { excluido, previstoExcluido } = AVISOS[lancamento.tipo];
      setAviso({
        chave: `${lancamento.id}-excluido`,
        texto: `${lancamento.status === "previsto" ? previstoExcluido : excluido}.`,
        desfazer: () => void desfazerExclusao(lancamento),
      });
    },
    [mudarAqui, desfazerExclusao],
  );

  /** Exclui a compra parcelada inteira; o "Desfazer" devolve as parcelas. */
  const excluirCompra = useCallback(
    async (lancamento: Lancamento) => {
      const excluidas = await (await obterRepositorio()).excluirParcelas(lancamento.parcela!.parcelamentoId);
      const ids = new Set(excluidas.map((parcela) => parcela.id));
      mudarAqui((dados) => ({ ...dados, lancamentos: dados.lancamentos.filter((l) => !ids.has(l.id)) }));
      setEditando(null);
      setAviso({
        chave: `${lancamento.id}-compra-excluida`,
        texto: `Compra excluída: saíram as ${excluidas.length} parcelas.`,
        desfazer: () => void desfazerExclusaoDaCompra(excluidas),
      });
    },
    [mudarAqui, desfazerExclusaoDaCompra],
  );

  const ensinar = useCallback(
    async (termo: string, categoriaId: string) => {
      const regra = await (await obterRepositorio()).salvarRegra(termo, categoriaId);
      mudarDados((dados) => ({
        ...dados,
        regras: [...dados.regras.filter((existente) => existente.termo !== regra.termo), regra],
      }));
      setAviso({ chave: regra.id + regra.categoriaId, texto: "Pronto: da próxima vez, já vai certo." });
    },
    [mudarDados],
  );

  /** Só na demo: tudo volta à família de exemplo; o aviso tem "Desfazer". */
  const restaurar = useCallback(async () => {
    try {
      const desfazer = await restaurarDadosDeExemplo();
      versao.current += 1;
      setEditando(null);
      setRecente(null);
      setEstado({ tipo: "pronto", dados: await carregar() });
      setAviso({
        chave: `restaurado-${Date.now()}`,
        texto: "Dados de exemplo restaurados.",
        desfazer: () => {
          desfazer();
          versao.current += 1;
          carregar().then(
            (dados) => {
              setEstado({ tipo: "pronto", dados });
              setAviso({ chave: `restauracao-desfeita-${Date.now()}`, texto: "Restauração desfeita." });
            },
            (erro: unknown) => setAviso({ chave: `erro-${Date.now()}`, texto: mensagemDoErro(erro) }),
          );
        },
      });
    } catch (erro) {
      setAviso({ chave: `erro-${Date.now()}`, texto: mensagemDoErro(erro) });
    }
  }, []);

  /** Fechar o resumo do dia 1: neste aparelho, ele não volta. */
  const fecharResumo = useCallback(
    (mes: string) => {
      guardarResumoFechado(mes);
      mudarDados((dados) => ({ ...dados, fechamento: null }));
    },
    [mudarDados],
  );

  const sumirAviso = useCallback(() => {
    setAviso(null);
    setRecente(null);
  }, []);

  if (estado.tipo === "carregando") {
    return <p className="mx-auto w-full max-w-md px-4 py-16 text-zinc-500">Carregando…</p>;
  }
  if (estado.tipo === "sem-familia") {
    return (
      <main className="mx-auto w-full max-w-md px-4 py-16">
        <AvisoSemFamilia />
      </main>
    );
  }
  if (estado.tipo === "falhou") {
    return (
      <main className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 py-16">
        <p role="alert">{estado.mensagem}</p>
        <button type="button" className={`${botaoDiscreto} w-fit`} onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
      </main>
    );
  }

  const { dados } = estado;
  const mesDeHoje = mesDe(dados.hoje);
  const noMesDeHoje = dados.mes === mesDeHoje;
  const previstos = dados.lancamentos.filter((lancamento) => lancamento.status === "previsto");
  // Só no mês de hoje, e só nos primeiros dias: no dia 8, sai sozinho
  const fechamento =
    noMesDeHoje && eTempoDoResumo(dados.hoje) && dados.fechamento?.mes === mesAnterior(mesDeHoje)
      ? dados.fechamento
      : null;

  return (
    <>
      <header className="mx-auto flex w-full max-w-md flex-col gap-2 px-4 pt-6">
        {MODO === "demo" && (
          <button type="button" className={`${botaoDiscreto} -ml-3 self-start`} onClick={() => void restaurar()}>
            Restaurar dados de exemplo
          </button>
        )}
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-sm text-zinc-500">{dados.familia.nome}</p>
          <div className="-mr-3 shrink-0">
            <BotaoSair />
          </div>
        </div>
        {/* Numa linha só dela: cabe no celular estreito e ainda tem lugar para as telas que vêm */}
        <nav className="-mx-3 flex flex-wrap items-center gap-1" aria-label="Menu">
          <Link href="/busca" className={botaoDiscreto}>
            Busca
          </Link>
          <Link href="/relatorios" className={botaoDiscreto}>
            Relatórios
          </Link>
          <Link href="/orcamento" className={botaoDiscreto}>
            Orçamento
          </Link>
          <Link href="/contas-fixas" className={botaoDiscreto}>
            Contas fixas
          </Link>
          <Link href="/cartoes" className={botaoDiscreto}>
            Cartões
          </Link>
          <Link href="/membros" className={botaoDiscreto}>
            Membros
          </Link>
          <Link href="/telegram" className={botaoDiscreto}>
            Telegram
          </Link>
          <Link href="/importar" className={botaoDiscreto}>
            Importar
          </Link>
        </nav>
        <div className="flex items-center justify-between gap-2">
          <h1 aria-live="polite" className="text-2xl font-semibold tracking-tight">
            {comMaiuscula(nomeDoMes(dados.mes))}
          </h1>
          <div className="-mr-3 flex shrink-0 items-center">
            <SetaDoMes direcao="anterior" onClick={() => irParaMes(dados.mes, mesAnterior(dados.mes))} />
            {/* Gasto não tem data no futuro: o mês de hoje é o último */}
            <SetaDoMes
              direcao="seguinte"
              disabled={dados.mes >= mesDeHoje}
              onClick={() => irParaMes(dados.mes, mesSeguinte(dados.mes))}
            />
          </div>
        </div>
        {!noMesDeHoje && (
          <button
            type="button"
            className={`${botaoDiscreto} -ml-3 self-start`}
            onClick={() => irParaMes(dados.mes, mesDeHoje)}
          >
            Voltar para {nomeDoMes(mesDeHoje).split(" ")[0]}
          </button>
        )}
      </header>

      {/* Espaço embaixo para a lista não ficar atrás do campo */}
      <main className="mx-auto w-full max-w-md flex-1 px-4 pt-6 pb-64">
        <div
          aria-busy={dados.buscando}
          className={`flex flex-col gap-8 transition-opacity motion-reduce:transition-none ${
            dados.buscando ? "opacity-40" : ""
          }`}
        >
          {fechamento && (
            <FechamentoDoMes
              fechamento={fechamento}
              categorias={dados.categorias}
              onFechar={() => fecharResumo(fechamento.mes)}
            />
          )}
          <ResumoDoMes
            lancamentos={dados.lancamentos}
            categorias={dados.categorias}
            membros={dados.membros}
            previsao={projetarMesSimples(dados.lancamentos, dados.recorrencias, dados.mes, dados.hoje)}
            entre={
              <>
                {previstos.length > 0 && (
                  <ContasDoMes
                    previstos={previstos}
                    categorias={dados.categorias}
                    hoje={dados.hoje}
                    onAbrir={setEditando}
                  />
                )}
                <OrcamentoDoMes
                  lancamentos={dados.lancamentos}
                  orcamentos={dados.orcamentos}
                  recorrencias={dados.recorrencias}
                  categorias={dados.categorias}
                  mes={dados.mes}
                  hoje={dados.hoje}
                />
              </>
            }
          />
          <ListaDoMes
            mes={dados.mes}
            lancamentos={dados.lancamentos}
            categorias={dados.categorias}
            membros={dados.membros}
            hoje={dados.hoje}
            recente={recente}
            onEditar={setEditando}
          />
        </div>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-10">
        <div className="mb-3">
          <AvisoDesfazer aviso={aviso} onSumir={sumirAviso} />
        </div>
        <div className="border-t border-zinc-200 bg-white/95 pb-[max(env(safe-area-inset-bottom),0.75rem)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
          <div className="mx-auto w-full max-w-md px-4 pt-3">
            <Doca
              hoje={dados.hoje}
              eu={dados.eu}
              membros={dados.membros}
              categorias={dados.categorias}
              contas={dados.contas}
              regras={dados.regras}
              contaPadraoId={dados.contaPadraoId}
              onSalvar={salvar}
              onEnsinar={ensinar}
            />
          </div>
        </div>
      </div>

      {editando && (
        <EditarLancamento
          key={editando.id}
          lancamento={editando}
          hoje={dados.hoje}
          eu={dados.eu}
          membros={dados.membros}
          categorias={dados.categorias}
          contas={dados.contas}
          regras={dados.regras}
          onSalvar={(mudancas, daCompra) => alterar(editando, mudancas, daCompra)}
          onExcluir={() => excluir(editando)}
          onExcluirCompra={() => excluirCompra(editando)}
          onFechar={() => setEditando(null)}
        />
      )}
    </>
  );
}
