import type { Categoria, Lancamento, Meta, MovimentoDaMeta, Orcamento, Recorrencia } from "@/lib/dados/repositorio";
import { vencimentoNoMes } from "@/lib/recorrencias";
import { diasNoMes, mesAnterior, mesDe, mesSeguinte } from "@/lib/meses";

// O orçamento do mês, calculado na hora a partir dos limites e dos lançamentos:
// nada de "quanto já gastou" guardado. A mesma conta serve à família e à demo,
// à tela inicial e à tela do orçamento.

/**
 * Onde o gasto está perto do limite: abaixo de 80%, tranquilo; de 80% em
 * diante, perto; de 100% em diante, passou (chegar no limite já conta).
 */
export type Situacao = "ok" | "perto" | "passou";

/** O limite que vale para a categoria no mês: o definido no próprio mês ou, antes dele, o mais recente. */
export function limiteNoMes(orcamentos: readonly Orcamento[], categoriaId: string, mes: string): Orcamento | null {
  let vigente: Orcamento | null = null;
  for (const orcamento of orcamentos) {
    if (orcamento.categoriaId !== categoriaId || orcamento.mes > mes) continue;
    if (!vigente || orcamento.mes > vigente.mes) vigente = orcamento;
  }
  return vigente;
}

/** O próximo limite definido para a categoria depois de `mes`: é até onde vale o de agora. */
export function proximoLimite(orcamentos: readonly Orcamento[], categoriaId: string, mes: string): Orcamento | null {
  let proximo: Orcamento | null = null;
  for (const orcamento of orcamentos) {
    if (orcamento.categoriaId !== categoriaId || orcamento.mes <= mes) continue;
    if (!proximo || orcamento.mes < proximo.mes) proximo = orcamento;
  }
  return proximo;
}

/** Os limites que valem no mês, por categoria — só das categorias que têm limite. */
export function limitesNoMes(orcamentos: readonly Orcamento[], mes: string): Map<string, number> {
  const categorias = new Set(orcamentos.map((orcamento) => orcamento.categoriaId));
  const limites = new Map<string, number>();
  for (const categoriaId of categorias) {
    const limite = limiteNoMes(orcamentos, categoriaId, mes)?.limiteCentavos;
    if (limite != null) limites.set(categoriaId, limite);
  }
  return limites;
}

export function situacaoDoLimite(gastoCentavos: number, limiteCentavos: number): Situacao {
  if (gastoCentavos >= limiteCentavos) return "passou";
  // 80% sem arredondar: 5 × gasto ≥ 4 × limite
  if (gastoCentavos * 5 >= limiteCentavos * 4) return "perto";
  return "ok";
}

/** Quanto do limite já foi, em %: para baixo, para 79,9% não aparecer como 80%. */
export function porcentagemDoLimite(gastoCentavos: number, limiteCentavos: number): number {
  return Math.floor((gastoCentavos * 100) / limiteCentavos);
}

/** O gasto do mês por categoria: despesa já paga, a mesma regra do "gasto no mês". */
function gastoPorCategoria(lancamentos: readonly Lancamento[]): Map<string, number> {
  const gasto = new Map<string, number>();
  for (const lancamento of lancamentos) {
    if (lancamento.tipo !== "despesa" || lancamento.status !== "pago") continue;
    gasto.set(lancamento.categoriaId, (gasto.get(lancamento.categoriaId) ?? 0) + lancamento.valorCentavos);
  }
  return gasto;
}

export interface LinhaDoOrcamento {
  categoriaId: string;
  /** Nulo: a categoria não tem limite neste mês. */
  limiteCentavos: number | null;
  /** O gasto do mês na categoria: despesa já paga. */
  gastoCentavos: number;
  /** Contas fixas da categoria ainda a pagar no mês: não contam no gasto, mas já têm destino. */
  previstoCentavos: number;
  /** Só de quem tem limite. */
  situacao: Situacao | null;
}

/**
 * Cada categoria de gasto no mês: as que têm limite primeiro, da mais perto
 * de estourar para a mais folgada; depois as sem limite, da que mais gastou
 * para a que menos gastou (e, no empate, pelo nome).
 */
export function orcamentoDasCategorias(
  lancamentos: readonly Lancamento[],
  orcamentos: readonly Orcamento[],
  mes: string,
  categorias: readonly Categoria[],
): LinhaDoOrcamento[] {
  const gasto = gastoPorCategoria(lancamentos);
  const previsto = new Map<string, number>();
  for (const lancamento of lancamentos) {
    if (lancamento.tipo !== "despesa" || lancamento.status !== "previsto") continue;
    previsto.set(lancamento.categoriaId, (previsto.get(lancamento.categoriaId) ?? 0) + lancamento.valorCentavos);
  }
  const limites = limitesNoMes(orcamentos, mes);
  const nome = new Map(categorias.map((categoria) => [categoria.id, categoria.nome]));

  const linhas = categorias
    .filter((categoria) => categoria.tipo === "despesa")
    .map((categoria): LinhaDoOrcamento => {
      const limiteCentavos = limites.get(categoria.id) ?? null;
      const gastoCentavos = gasto.get(categoria.id) ?? 0;
      return {
        categoriaId: categoria.id,
        limiteCentavos,
        gastoCentavos,
        previstoCentavos: previsto.get(categoria.id) ?? 0,
        situacao: limiteCentavos === null ? null : situacaoDoLimite(gastoCentavos, limiteCentavos),
      };
    });

  const parte = (linha: LinhaDoOrcamento) => linha.gastoCentavos / linha.limiteCentavos!;
  const porNome = (a: LinhaDoOrcamento, b: LinhaDoOrcamento) =>
    (nome.get(a.categoriaId) ?? "").localeCompare(nome.get(b.categoriaId) ?? "", "pt-BR");
  return linhas.sort((a, b) => {
    if ((a.limiteCentavos === null) !== (b.limiteCentavos === null)) return a.limiteCentavos === null ? 1 : -1;
    if (a.limiteCentavos !== null) return parte(b) - parte(a) || porNome(a, b);
    return b.gastoCentavos - a.gastoCentavos || porNome(a, b);
  });
}

export interface TotalDoOrcamento {
  /** A soma dos limites do mês. */
  limiteCentavos: number;
  /** O gasto do mês nas categorias que têm limite. */
  gastoCentavos: number;
  /** O que ainda está a pagar nessas categorias. */
  previstoCentavos: number;
}

/** O orçamento do mês inteiro: só as categorias com limite entram. */
export function totalDoOrcamento(linhas: readonly LinhaDoOrcamento[]): TotalDoOrcamento {
  const total: TotalDoOrcamento = { limiteCentavos: 0, gastoCentavos: 0, previstoCentavos: 0 };
  for (const linha of linhas) {
    if (linha.limiteCentavos === null) continue;
    total.limiteCentavos += linha.limiteCentavos;
    total.gastoCentavos += linha.gastoCentavos;
    total.previstoCentavos += linha.previstoCentavos;
  }
  return total;
}

export interface Ritmo {
  /** O dia de hoje no mês e quantos dias o mês tem. */
  dia: number;
  dias: number;
  /**
   * O tanto do orçamento que já era para ter ido até hoje: as contas fixas que
   * já venceram, inteiras, e o resto do limite dividido igual pelos dias.
   */
  esperadoCentavos: number;
  /** Gasto menos esperado: negativo é abaixo do ritmo (sobrando). */
  diferencaCentavos: number;
  /** O esperado até hoje de cada categoria com limite. */
  esperadoPorCategoria: Map<string, number>;
  /** Quanto do esperado são contas fixas que já venceram. */
  fixasVencidasCentavos: number;
}

/**
 * O ritmo do mês: quanto já foi gasto contra quanto era esperado até hoje. Só
 * faz sentido no mês de hoje. Dividir o limite igual pelos dias erraria feio
 * na categoria do aluguel, que sai de uma vez no dia 10 — então as contas
 * fixas de gasto contam inteiras a partir do vencimento, e só o resto do
 * limite se espalha pelo mês.
 */
export function ritmoDoMes(
  linhas: readonly LinhaDoOrcamento[],
  recorrencias: readonly Recorrencia[],
  mes: string,
  hoje: string,
): Ritmo | null {
  const comLimite = linhas.filter((linha) => linha.limiteCentavos !== null);
  if (mesDe(hoje) !== mes || comLimite.length === 0) return null;
  const dias = diasNoMes(mes);
  const dia = Number(hoje.slice(8, 10));

  let esperado = 0;
  let gasto = 0;
  let fixasVencidasCentavos = 0;
  const esperadoPorCategoria = new Map<string, number>();
  for (const linha of comLimite) {
    let fixas = 0;
    let vencidas = 0;
    for (const recorrencia of recorrencias) {
      if (recorrencia.tipo !== "despesa" || recorrencia.categoriaId !== linha.categoriaId) continue;
      fixas += recorrencia.valorCentavos;
      if (vencimentoNoMes(mes, recorrencia.dia) <= hoje) vencidas += recorrencia.valorCentavos;
    }
    const daCategoria = vencidas + (Math.max(linha.limiteCentavos! - fixas, 0) * dia) / dias;
    esperadoPorCategoria.set(linha.categoriaId, Math.round(daCategoria));
    esperado += daCategoria;
    gasto += linha.gastoCentavos;
    fixasVencidasCentavos += vencidas;
  }
  const esperadoCentavos = Math.round(esperado);
  return {
    dia,
    dias,
    esperadoCentavos,
    diferencaCentavos: gasto - esperadoCentavos,
    esperadoPorCategoria,
    fixasVencidasCentavos,
  };
}

export interface Alerta {
  categoriaId: string;
  situacao: Exclude<Situacao, "ok">;
  gastoCentavos: number;
  limiteCentavos: number;
}

const GRAVIDADE: Record<Situacao, number> = { ok: 0, perto: 1, passou: 2 };

/**
 * O aviso do orçamento na hora em que acontece: a categoria que, com a
 * mudança, chegou a 80% do limite ou passou dele. Se for mais de uma, a mais
 * grave. Quem já estava lá antes não avisa de novo.
 */
export function alertaDoOrcamento(
  antes: readonly Lancamento[],
  depois: readonly Lancamento[],
  limites: ReadonlyMap<string, number>,
): Alerta | null {
  const gastoAntes = gastoPorCategoria(antes);
  const gastoDepois = gastoPorCategoria(depois);
  let alerta: Alerta | null = null;
  for (const [categoriaId, limiteCentavos] of limites) {
    const gastoCentavos = gastoDepois.get(categoriaId) ?? 0;
    const agora = situacaoDoLimite(gastoCentavos, limiteCentavos);
    const era = situacaoDoLimite(gastoAntes.get(categoriaId) ?? 0, limiteCentavos);
    if (agora === "ok" || GRAVIDADE[agora] <= GRAVIDADE[era]) continue;
    if (!alerta || GRAVIDADE[agora] > GRAVIDADE[alerta.situacao]) {
      alerta = { categoriaId, situacao: agora, gastoCentavos, limiteCentavos };
    }
  }
  return alerta;
}

/** O que já foi guardado na meta: a soma do que entrou e saiu — tudo, ou só antes do dia `antesDe`. */
function guardadoNaMeta(metaId: string, movimentos: readonly MovimentoDaMeta[], antesDe?: string): number {
  let guardado = 0;
  for (const movimento of movimentos) {
    if (movimento.metaId !== metaId || (antesDe !== undefined && movimento.data >= antesDe)) continue;
    guardado += movimento.valorCentavos;
  }
  return guardado;
}

/** O que entrou (menos o que saiu) na meta durante o mês. */
export function guardadoNoMes(metaId: string, movimentos: readonly MovimentoDaMeta[], mes: string): number {
  let guardado = 0;
  for (const movimento of movimentos) {
    if (movimento.metaId === metaId && mesDe(movimento.data) === mes) guardado += movimento.valorCentavos;
  }
  return guardado;
}

/**
 * Se a meta pede dinheiro no mês: entrou no plano até ele, e ainda não tinha
 * chegado lá quando o mês começou. A que chega lá no meio do mês ainda conta
 * naquele mês, e sai do plano no seguinte.
 */
export function metaNoPlano(meta: Meta, movimentos: readonly MovimentoDaMeta[], mes: string): boolean {
  if (meta.desde > mes) return false;
  return guardadoNaMeta(meta.id, movimentos, `${mes}-01`) < meta.alvoCentavos;
}

export interface RendaComDestino {
  /** O que entra no mês: o que já entrou e o que ainda vai entrar (previsto). */
  rendaCentavos: number;
  /** A soma dos limites das categorias no mês. */
  limitesCentavos: number;
  /** O "por mês" das metas que estão no plano do mês. */
  metasCentavos: number;
  /** Renda menos os destinos: negativo é destino demais para a renda. */
  semDestinoCentavos: number;
}

/**
 * A renda com destino, o jeito "envelope": da renda do mês, quanto já tem
 * destino (os limites das categorias e o que vai para as metas) e quanto ainda
 * não tem. É planejamento: o que conta é o limite, não o gasto.
 */
export function rendaComDestino(dados: {
  lancamentos: readonly Lancamento[];
  orcamentos: readonly Orcamento[];
  metas: readonly Meta[];
  movimentos: readonly MovimentoDaMeta[];
  mes: string;
}): RendaComDestino {
  let rendaCentavos = 0;
  for (const lancamento of dados.lancamentos) {
    if (lancamento.tipo === "receita") rendaCentavos += lancamento.valorCentavos;
  }
  let limitesCentavos = 0;
  for (const limite of limitesNoMes(dados.orcamentos, dados.mes).values()) limitesCentavos += limite;
  let metasCentavos = 0;
  for (const meta of dados.metas) {
    if (metaNoPlano(meta, dados.movimentos, dados.mes)) metasCentavos += meta.porMesCentavos;
  }
  return {
    rendaCentavos,
    limitesCentavos,
    metasCentavos,
    semDestinoCentavos: rendaCentavos - limitesCentavos - metasCentavos,
  };
}

export interface ProgressoDaMeta {
  /** O que já foi guardado, somando tudo o que entrou e saiu. */
  guardadoCentavos: number;
  /** O que falta para o alvo; zero quando chegou lá. */
  faltaCentavos: number;
  alcancada: boolean;
  /**
   * O mês em que chega lá guardando o "por mês" — contando o que ainda cabe no
   * mês de hoje. Nulo quando já chegou.
   */
  chegaEm: string | null;
}

export function progressoDaMeta(meta: Meta, movimentos: readonly MovimentoDaMeta[], mesDeHoje: string): ProgressoDaMeta {
  const guardadoCentavos = guardadoNaMeta(meta.id, movimentos);
  const faltaCentavos = Math.max(meta.alvoCentavos - guardadoCentavos, 0);
  if (faltaCentavos === 0) return { guardadoCentavos, faltaCentavos, alcancada: true, chegaEm: null };

  // O que ainda cabe neste mês; o resto, um "por mês" a cada mês seguinte
  const cabeNoMes = Math.max(meta.porMesCentavos - guardadoNoMes(meta.id, movimentos, mesDeHoje), 0);
  let chegaEm = mesDeHoje;
  if (faltaCentavos > cabeNoMes) {
    const meses = Math.ceil((faltaCentavos - cabeNoMes) / meta.porMesCentavos);
    for (let i = 0; i < meses; i++) chegaEm = mesSeguinte(chegaEm);
  }
  return { guardadoCentavos, faltaCentavos, alcancada: false, chegaEm };
}

/** Quantos meses de antes entram na média que a tela sugere como limite. */
export const MESES_DA_MEDIA = 3;

export interface MediaDeGasto {
  /** A média por mês, nos meses usados. */
  mediaCentavos: number;
  /** Os meses que entraram na conta (`AAAA-MM`), do mais antigo ao mais novo. */
  meses: string[];
}

/**
 * O quanto a categoria costuma gastar: a média dos três meses antes de `mes`
 * — só os que têm algum lançamento, para a família que começou há pouco não
 * ter a média puxada para baixo por meses vazios. Sem nenhum, nulo.
 */
export function mediaDeGasto(lancamentos: readonly Lancamento[], categoriaId: string, mes: string): MediaDeGasto | null {
  const anteriores: string[] = [];
  let anterior = mes;
  for (let i = 0; i < MESES_DA_MEDIA; i++) {
    anterior = mesAnterior(anterior);
    anteriores.unshift(anterior);
  }
  const usados = anteriores.filter((candidato) => lancamentos.some((lancamento) => mesDe(lancamento.data) === candidato));
  if (usados.length === 0) return null;
  let total = 0;
  for (const lancamento of lancamentos) {
    if (lancamento.categoriaId !== categoriaId || lancamento.tipo !== "despesa" || lancamento.status !== "pago") continue;
    if (usados.includes(mesDe(lancamento.data))) total += lancamento.valorCentavos;
  }
  return { mediaCentavos: Math.round(total / usados.length), meses: usados };
}
