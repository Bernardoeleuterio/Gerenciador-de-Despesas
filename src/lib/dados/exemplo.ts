import { dividirEmParcelas } from "@/lib/cartao";
import { diaDaSemana } from "@/lib/lancamento-rapido/datas";
import { diasNoMes, mesAnterior, mesDe, mesSeguinte } from "@/lib/meses";
import { sementeDe, sorteador, type Sorteio } from "@/lib/sorteio";
import { CATEGORIAS_PADRAO } from "./categorias-padrao";
import { VERSAO_DEMO, type EstadoDemo, type LancamentoGuardado, type RecorrenciaGuardada } from "./estado-demo";
import type { Categoria, Conta, Convite, Membro, Meta, MovimentoDaMeta, Orcamento } from "./repositorio";

/**
 * A família de exemplo da demo: seis meses de gastos que parecem de verdade —
 * salário no dia 5, aluguel no dia 10, mercado todo sábado, delivery no fim de
 * semana, a conta de luz mudando de um mês para o outro. As contas que se
 * repetem são contas fixas: no mês de hoje, as que ainda não venceram estão
 * previstas, esperando alguém marcar como paga. De vez em quando, uma compra
 * parcelada no cartão, com as parcelas que ainda vêm nos meses seguintes.
 * Ela tem limites para as categorias principais (o do mercado subiu no meio
 * do caminho) e duas metas, com o que guarda todo dia 6, depois do salário.
 * Em janeiro e julho, um fim de semana na praia, com os gastos marcados com
 * #viagem-praia.
 *
 * Tudo sai de uma semente: a mesma semente e o mesmo "hoje" dão exatamente os
 * mesmos dados (é o que deixa os prints do README reproduzíveis). Cada mês
 * tem a sua própria semente, então outubro sai sempre igual, em qualquer dia
 * em que a demo abrir.
 */

/** A semente da família de exemplo. */
export const SEMENTE_DO_EXEMPLO = 2026;

/** O mês de hoje (até hoje) e os cinco anteriores. */
export const MESES_DO_EXEMPLO = 6;

type NomeDaCategoria = (typeof CATEGORIAS_PADRAO)[number]["nome"];
type Quem = "voce" | "ana" | "ninguem";
type Forma = "pix" | "cartao" | "dinheiro";

/** Um gasto (ou uma receita) do dia, antes de virar lançamento. O tipo vem da categoria. */
interface Gasto {
  descricao: string;
  categoria: NomeDaCategoria;
  centavos: number;
  forma: Forma;
  quem: Quem;
  /** Só para ordenar o dia: a padaria de manhã vem antes do delivery da noite. */
  hora: number;
  /** Veio de uma conta fixa: a posição dela em CONTAS_FIXAS. */
  fixa?: number;
  /** As tags, sem o "#": os gastos da viagem levam a dela. */
  tags?: string[];
}

interface ContaFixa {
  descricao: string;
  categoria: NomeDaCategoria;
  dia: number;
  /** O valor esperado: é o da conta fixa, e o do previsto. */
  centavos: number;
  /** A conta que varia (luz, água): o valor pago sai sorteado nesta faixa, em reais. */
  varia?: [number, number];
  forma: Forma;
  quem: Exclude<Quem, "ninguem">;
  hora: number;
}

/** Uma compra parcelada no cartão: as parcelas saem do dividirEmParcelas, como no app. */
interface CompraParcelada {
  descricao: string;
  categoria: NomeDaCategoria;
  /** O total da compra. */
  centavos: number;
  parcelas: number;
  /** O dia da compra: é o da primeira parcela. */
  data: string;
  quem: Exclude<Quem, "ninguem">;
}

/** A compra parcelada mais longa do exemplo: é até quantos meses para trás as compras importam. */
const MAIS_PARCELAS = 12;

/** As contas fixas da família de exemplo, com os salários. */
const CONTAS_FIXAS: readonly ContaFixa[] = [
  { descricao: "salário", categoria: "Salário", dia: 5, centavos: 420_000, forma: "pix", quem: "voce", hora: 6 },
  { descricao: "salário", categoria: "Salário", dia: 5, centavos: 300_000, forma: "pix", quem: "ana", hora: 6 },
  { descricao: "academia", categoria: "Saúde", dia: 5, centavos: 10_990, forma: "cartao", quem: "voce", hora: 7 },
  { descricao: "netflix", categoria: "Assinaturas", dia: 7, centavos: 4_490, forma: "cartao", quem: "voce", hora: 9 },
  { descricao: "curso de inglês", categoria: "Educação", dia: 8, centavos: 32_000, forma: "pix", quem: "ana", hora: 10 },
  { descricao: "aluguel", categoria: "Moradia", dia: 10, centavos: 180_000, forma: "pix", quem: "voce", hora: 9 },
  { descricao: "condomínio", categoria: "Moradia", dia: 10, centavos: 42_000, forma: "pix", quem: "voce", hora: 9 },
  { descricao: "internet", categoria: "Contas da casa", dia: 12, centavos: 9_990, forma: "pix", quem: "voce", hora: 9 },
  { descricao: "spotify", categoria: "Assinaturas", dia: 14, centavos: 2_190, forma: "cartao", quem: "ana", hora: 9 },
  { descricao: "luz", categoria: "Contas da casa", dia: 15, centavos: 20_000, varia: [140, 260], forma: "pix", quem: "voce", hora: 10 },
  { descricao: "celular", categoria: "Contas da casa", dia: 18, centavos: 5_999, forma: "cartao", quem: "ana", hora: 9 },
  { descricao: "água", categoria: "Contas da casa", dia: 20, centavos: 9_000, varia: [68, 112], forma: "pix", quem: "voce", hora: 10 },
];

/**
 * Os limites da família de exemplo, desde o primeiro mês: as categorias
 * principais. Somam R$ 6.500 — com as metas, R$ 7.000 dos R$ 7.200 dos salários.
 */
const LIMITES: readonly { categoria: NomeDaCategoria; centavos: number }[] = [
  { categoria: "Moradia", centavos: 250_000 },
  { categoria: "Mercado", centavos: 170_000 },
  { categoria: "Delivery e restaurantes", centavos: 65_000 },
  { categoria: "Transporte", centavos: 60_000 },
  { categoria: "Contas da casa", centavos: 55_000 },
  { categoria: "Lazer", centavos: 30_000 },
];

/** O mercado subiu, e o limite subiu junto: de dois meses atrás em diante, R$ 1.900. */
const MERCADO_DEPOIS = 190_000;

/** As metas da família de exemplo. A reserva já tinha um tanto guardado quando entrou no app. */
const METAS: readonly { nome: string; alvo: number; porMes: number; jaTinha: number }[] = [
  { nome: "Viagem de férias", alvo: 600_000, porMes: 30_000, jaTinha: 0 },
  { nome: "Reserva de emergência", alvo: 2_000_000, porMes: 20_000, jaTinha: 450_000 },
];

/** O dia em que a família guarda nas metas: logo depois do salário. */
const DIA_DE_GUARDAR = 6;

/** Um valor qualquer entre `min` e `max` reais, com centavos quebrados (mercado, luz). */
function valor(sorteio: Sorteio, min: number, max: number): number {
  return sorteio.inteiro(min * 100, max * 100);
}

/** Um preço de cardápio entre `min` e `max` reais: termina em ,00, ,50 ou ,90. */
function preco(sorteio: Sorteio, min: number, max: number): number {
  return sorteio.inteiro(min, max - 1) * 100 + sorteio.um([0, 50, 90, 90]);
}

/**
 * As compras parceladas de um mês: de vez em quando, um tênis em 3x, as
 * passagens de uma viagem ou um eletrodoméstico em 10x. Depende só da semente
 * e do mês (uma semente à parte: os gastos do mês saem iguais aos de antes).
 */
function comprasDoMes(mes: string, semente: number): CompraParcelada[] {
  const sorteio = sorteador(sementeDe(`${semente}:${mes}:compras`));
  const dia = () => `${mes}-${String(sorteio.inteiro(1, 28)).padStart(2, "0")}`;
  const compras: CompraParcelada[] = [];
  if (sorteio.chance(0.25)) {
    compras.push({ descricao: sorteio.um(["tênis", "roupa"]), categoria: "Compras e cuidados", centavos: preco(sorteio, 240, 520), parcelas: sorteio.um([2, 3]), data: dia(), quem: sorteio.um(["voce", "ana"]) });
  }
  if (sorteio.chance(0.1)) {
    compras.push({ descricao: "passagens da viagem", categoria: "Lazer", centavos: preco(sorteio, 900, 1_800), parcelas: sorteio.um([6, 10]), data: dia(), quem: "ana" });
  }
  if (sorteio.chance(0.08)) {
    compras.push({ descricao: sorteio.um(["geladeira", "fogão", "sofá", "colchão"]), categoria: "Moradia", centavos: preco(sorteio, 1_400, 3_200), parcelas: sorteio.um([10, MAIS_PARCELAS]), data: dia(), quem: "voce" });
  }
  return compras;
}

/** A tag da viagem de férias da família de exemplo: é ela que a busca junta. */
export const TAG_DA_VIAGEM = "viagem-praia";

/**
 * A viagem de férias: um fim de semana na praia, todo janeiro e todo julho (o
 * segundo, de sexta a domingo) — numa janela de seis meses sempre cabe uma.
 * Gastos de categorias diferentes (estrada, pousada, passeio, restaurante,
 * farmácia), todos com a mesma tag. Uma semente à parte: o resto do mês sai
 * igual ao de antes da viagem.
 */
function viagemDoMes(mes: string, semente: number): Map<string, Gasto[]> {
  const porDia = new Map<string, Gasto[]>();
  if (!["01", "07"].includes(mes.slice(5))) return porDia;
  const sorteio = sorteador(sementeDe(`${semente}:${mes}:viagem`));
  const data = (dia: number) => `${mes}-${String(dia).padStart(2, "0")}`;
  let sexta = 1;
  while (diaDaSemana(data(sexta)) !== 5) sexta++;
  sexta += 7;
  const lancar = (dia: number, gasto: Omit<Gasto, "tags">) => {
    porDia.set(data(dia), [...(porDia.get(data(dia)) ?? []), { ...gasto, tags: [TAG_DA_VIAGEM] }]);
  };
  lancar(sexta, { descricao: "pedágio", categoria: "Transporte", centavos: valor(sorteio, 12, 24), forma: "cartao", quem: "voce", hora: 8 });
  lancar(sexta, { descricao: "pousada", categoria: "Lazer", centavos: preco(sorteio, 380, 560), forma: "cartao", quem: "voce", hora: 15 });
  lancar(sexta + 1, { descricao: "passeio de barco", categoria: "Lazer", centavos: preco(sorteio, 60, 100), forma: "pix", quem: "ana", hora: 10 });
  lancar(sexta + 1, { descricao: "restaurante", categoria: "Delivery e restaurantes", centavos: preco(sorteio, 80, 140), forma: "cartao", quem: "ana", hora: 20 });
  lancar(sexta + 2, { descricao: "farmácia", categoria: "Saúde", centavos: valor(sorteio, 22, 48), forma: "pix", quem: "voce", hora: 9 });
  lancar(sexta + 2, { descricao: "almoço", categoria: "Delivery e restaurantes", centavos: preco(sorteio, 40, 80), forma: "cartao", quem: "voce", hora: 13 });
  lancar(sexta + 2, { descricao: "pedágio", categoria: "Transporte", centavos: valor(sorteio, 12, 24), forma: "cartao", quem: "voce", hora: 17 });
  return porDia;
}

/** Os gastos de um mês inteiro, por dia. Depende só da semente e do mês. */
function gastosDoMes(mes: string, semente: number): Map<string, Gasto[]> {
  const sorteio = sorteador(sementeDe(`${semente}:${mes}`));
  const porDia = new Map<string, Gasto[]>();
  const dias = diasNoMes(mes);
  const data = (dia: number) => `${mes}-${String(dia).padStart(2, "0")}`;
  const lancar = (dia: number, gasto: Gasto) => {
    const lista = porDia.get(data(dia)) ?? [];
    lista.push(gasto);
    porDia.set(data(dia), lista);
  };
  // Quem pagou: um ou outro; de vez em quando, ninguém em especial
  const quem = (): Quem => (sorteio.chance(0.08) ? "ninguem" : sorteio.um(["voce", "ana"]));

  // Todo mês, no mesmo dia: as contas fixas. A luz e a água mudam de um mês
  // para o outro (e o sorteio delas vem nesta ordem, para os meses saírem
  // iguais aos de antes das contas fixas)
  CONTAS_FIXAS.forEach(({ descricao, categoria, dia, centavos, varia, forma, quem, hora }, fixa) => {
    lancar(dia, { descricao, categoria, centavos: varia ? valor(sorteio, ...varia) : centavos, forma, quem, hora, fixa });
  });
  lancar(sorteio.inteiro(2, 6), {
    descricao: "ração",
    categoria: "Pets",
    centavos: valor(sorteio, 129, 189),
    forma: "cartao",
    quem: "ana",
    hora: 17,
  });

  // O dia a dia, conforme o dia da semana
  for (let dia = 1; dia <= dias; dia++) {
    const semana = diaDaSemana(data(dia)); // 0 = domingo … 6 = sábado
    const fimDeSemana = semana === 0 || semana === 6;

    if (semana !== 0 && sorteio.chance(0.45)) {
      lancar(dia, { descricao: "padaria", categoria: "Mercado", centavos: valor(sorteio, 7, 28), forma: sorteio.um(["dinheiro", "pix"]), quem: quem(), hora: 7 });
    }
    if (semana === 6) {
      lancar(dia, { descricao: "mercado", categoria: "Mercado", centavos: valor(sorteio, 220, 480), forma: sorteio.um(["cartao", "cartao", "pix"]), quem: sorteio.um(["voce", "ana"]), hora: 11 });
    }
    if (semana === 0 && sorteio.chance(0.6)) {
      lancar(dia, { descricao: "feira", categoria: "Mercado", centavos: valor(sorteio, 35, 95), forma: "dinheiro", quem: "ana", hora: 9 });
    }
    if (!fimDeSemana && sorteio.chance(0.18)) {
      lancar(dia, { descricao: sorteio.um(["almoço", "almoço", "marmita"]), categoria: "Delivery e restaurantes", centavos: preco(sorteio, 24, 48), forma: sorteio.um(["pix", "cartao"]), quem: quem(), hora: 12 });
    }
    // Delivery é coisa de fim de semana
    const delivery = semana === 5 ? 0.7 : semana === 6 ? 0.5 : semana === 0 ? 0.35 : 0;
    if (sorteio.chance(delivery)) {
      lancar(dia, { descricao: sorteio.um(["ifood", "ifood", "pizza", "hambúrguer", "sushi", "açaí"]), categoria: "Delivery e restaurantes", centavos: preco(sorteio, 42, 120), forma: "cartao", quem: quem(), hora: 20 });
    }
    if (sorteio.chance(0.13)) {
      lancar(dia, { descricao: "uber", categoria: "Transporte", centavos: valor(sorteio, 11, 38), forma: sorteio.um(["cartao", "pix"]), quem: sorteio.um(["ana", "ana", "voce"]), hora: 14 });
    }
    if (sorteio.chance(0.08)) {
      lancar(dia, { descricao: "farmácia", categoria: "Saúde", centavos: valor(sorteio, 14, 95), forma: sorteio.um(["cartao", "pix"]), quem: quem(), hora: 15 });
    }
    if (fimDeSemana && sorteio.chance(0.15)) {
      lancar(dia, { descricao: sorteio.um(["cinema", "passeio no parque", "bar", "teatro"]), categoria: "Lazer", centavos: preco(sorteio, 40, 150), forma: "cartao", quem: quem(), hora: 18 });
    }
  }

  // Uns poucos por mês, em dias quaisquer
  for (const [de, ate] of [[2, 12], [15, 26]]) {
    lancar(sorteio.inteiro(de, ate), { descricao: "posto", categoria: "Transporte", centavos: valor(sorteio, 160, 260), forma: "cartao", quem: "voce", hora: 8 });
  }
  lancar(sorteio.inteiro(3, 25), { descricao: "cabelo", categoria: "Compras e cuidados", centavos: preco(sorteio, 45, 90), forma: "pix", quem: sorteio.um(["voce", "ana"]), hora: 16 });
  if (sorteio.chance(0.45)) {
    lancar(sorteio.inteiro(1, 28), { descricao: sorteio.um(["roupa", "tênis"]), categoria: "Compras e cuidados", centavos: preco(sorteio, 80, 260), forma: "cartao", quem: quem(), hora: 16 });
  }
  if (sorteio.chance(0.2)) {
    lancar(sorteio.inteiro(1, 28), { descricao: "presente de aniversário", categoria: "Compras e cuidados", centavos: preco(sorteio, 50, 150), forma: "cartao", quem: quem(), hora: 16 });
  }
  if (sorteio.chance(0.25)) {
    lancar(sorteio.inteiro(1, 28), { descricao: sorteio.um(["consulta", "dentista", "exame"]), categoria: "Saúde", centavos: preco(sorteio, 150, 320), forma: "pix", quem: quem(), hora: 10 });
  }
  if (sorteio.chance(0.15)) {
    lancar(sorteio.inteiro(1, 28), { descricao: "chaveiro", categoria: "Outros", centavos: preco(sorteio, 30, 60), forma: "dinheiro", quem: "voce", hora: 13 });
  }

  // De vez em quando, um freela da Ana. (Depois de todos os gastos, para os
  // gastos de cada mês saírem iguais aos de antes das receitas.)
  if (sorteio.chance(0.5)) {
    lancar(sorteio.inteiro(8, 25), { descricao: "freela", categoria: "Renda extra", centavos: preco(sorteio, 350, 900), forma: "pix", quem: "ana", hora: 18 });
  }

  return porDia;
}

/**
 * A família de exemplo, como a demo guarda: o mês de `hoje` até `hoje` (e as
 * contas fixas que ainda vão vencer, previstas), e os cinco meses anteriores
 * inteiros.
 */
export function familiaDeExemplo(hoje: string, semente: number = SEMENTE_DO_EXEMPLO): EstadoDemo {
  // Primeiro o que não depende do dia: família, pessoas, categorias e contas
  // têm sempre os mesmos ids, em qualquer dia em que a demo abrir
  const fixo = sorteador(semente);
  const voce: Membro = { id: fixo.uuid(), apelido: "Visitante", papel: "admin" };
  const ana: Membro = { id: fixo.uuid(), apelido: "Ana", papel: "membro" };
  const familia = { id: fixo.uuid(), nome: "Família Demo" };
  const categorias: Categoria[] = CATEGORIAS_PADRAO.map(({ nome, icone, tipo }) => ({
    id: fixo.uuid(),
    nome,
    icone,
    tipo,
  }));
  const conta = (nome: string, tipo: Conta["tipo"], extra: Partial<Conta> = {}): Conta => ({
    id: fixo.uuid(),
    nome,
    tipo,
    donoId: null,
    diaFechamento: null,
    diaVencimento: null,
    ...extra,
  });
  const contas: Record<Forma, Conta> = {
    pix: conta("Pix / débito", "conta"),
    cartao: conta("Cartão de crédito", "cartao", { donoId: voce.id, diaFechamento: 3, diaVencimento: 10 }),
    dinheiro: conta("Dinheiro", "dinheiro"),
  };
  // Um convite pendente, para a tela de membros não ficar vazia (example.com
  // é um domínio reservado: não é o e-mail de ninguém)
  const convites: Convite[] = [{ id: fixo.uuid(), email: "lucia@example.com", apelido: "Vó Lúcia", papel: "membro" }];

  const categoria = new Map(categorias.map((item) => [item.nome, item]));
  const pessoa: Record<Quem, string | null> = { voce: voce.id, ana: ana.id, ninguem: null };
  // Já geraram o previsto do mês de hoje: é o que o exemplo traz
  const recorrencias: RecorrenciaGuardada[] = CONTAS_FIXAS.map((fixa) => ({
    id: fixo.uuid(),
    tipo: categoria.get(fixa.categoria)!.tipo,
    descricao: fixa.descricao,
    valorCentavos: fixa.centavos,
    dia: fixa.dia,
    categoriaId: categoria.get(fixa.categoria)!.id,
    contaId: contas[fixa.forma].id,
    pagoPor: pessoa[fixa.quem],
    geradaAte: `${mesDe(hoje)}-01`,
  }));

  const meses = [mesDe(hoje)];
  while (meses.length < MESES_DO_EXEMPLO) meses.unshift(mesAnterior(meses[0]));

  // O orçamento: os limites desde o primeiro mês, e o do mercado mudado dois meses atrás
  const definido = (nome: NomeDaCategoria, mes: string, centavos: number): Orcamento => ({
    id: sorteador(sementeDe(`${semente}:orcamento:${nome}:${mes}`)).uuid(),
    categoriaId: categoria.get(nome)!.id,
    mes,
    limiteCentavos: centavos,
  });
  const mudouOMercado = mesAnterior(mesAnterior(mesDe(hoje)));
  const orcamentos = [
    ...LIMITES.map(({ categoria: nome, centavos }) => definido(nome, meses[0], centavos)),
    definido("Mercado", mudouOMercado, MERCADO_DEPOIS),
  ];

  // As metas, no plano desde o primeiro mês; todo dia 6, o que cabe nelas. De
  // vez em quando, a viagem fica com a metade (um mês mais apertado)
  const metas: Meta[] = METAS.map(({ nome, alvo, porMes }) => ({
    id: fixo.uuid(),
    nome,
    alvoCentavos: alvo,
    porMesCentavos: porMes,
    desde: meses[0],
  }));
  const movimentosDasMetas: MovimentoDaMeta[] = [];
  for (const mes of meses) {
    const dia = `${mes}-${String(DIA_DE_GUARDAR).padStart(2, "0")}`;
    if (dia > hoje) continue;
    const sorteio = sorteador(sementeDe(`${semente}:${mes}:metas`));
    METAS.forEach(({ porMes, jaTinha }, indice) => {
      const apertado = indice === 0 && sorteio.chance(0.25);
      const valor = (apertado ? porMes / 2 : porMes) + (mes === meses[0] ? jaTinha : 0);
      movimentosDasMetas.push({ id: sorteio.uuid(), metaId: metas[indice].id, data: dia, valorCentavos: valor });
    });
  }

  // As compras parceladas, pelo dia da compra. As dos meses de antes contam
  // também: as parcelas delas caem nestes meses. A que ainda não aconteceu, não.
  const inicioDosMeses = `${meses[0]}-01`;
  let mesDaCompra = meses[0];
  for (let atras = 1; atras < MAIS_PARCELAS; atras++) mesDaCompra = mesAnterior(mesDaCompra);
  const compraNoDia = new Map<string, CompraParcelada[]>();
  for (; mesDaCompra <= mesDe(hoje); mesDaCompra = mesSeguinte(mesDaCompra)) {
    for (const compra of comprasDoMes(mesDaCompra, semente)) {
      if (compra.data <= hoje) compraNoDia.set(compra.data, [...(compraNoDia.get(compra.data) ?? []), compra]);
    }
  }

  const lancamentos: LancamentoGuardado[] = [];
  let sequencia = 1;
  // Todas as parcelas nascem juntas, no dia da compra — e só ficam as destes meses em diante
  const lancarCompra = (compra: CompraParcelada) => {
    const ids = sorteador(sementeDe(`${semente}:${compra.data}:${compra.descricao}`));
    const parcelamentoId = ids.uuid();
    for (const parcela of dividirEmParcelas(compra.centavos, compra.parcelas, compra.data)) {
      const id = ids.uuid();
      if (parcela.data < inicioDosMeses) continue;
      lancamentos.push({
        id,
        tipo: "despesa",
        valorCentavos: parcela.valorCentavos,
        data: parcela.data,
        descricao: compra.descricao,
        categoriaId: categoria.get(compra.categoria)!.id,
        contaId: contas.cartao.id,
        pagoPor: pessoa[compra.quem],
        status: "pago",
        parcela: { parcelamentoId, numero: parcela.numero, total: compra.parcelas },
        tags: [],
        sequencia: sequencia++,
        recorrenciaId: null,
      });
    }
  };
  for (const data of [...compraNoDia.keys()].filter((dia) => dia < inicioDosMeses).sort()) {
    compraNoDia.get(data)!.forEach(lancarCompra);
  }

  for (const mes of meses) {
    const porDia = gastosDoMes(mes, semente);
    for (const [data, daViagem] of viagemDoMes(mes, semente)) porDia.set(data, [...(porDia.get(data) ?? []), ...daViagem]);
    const ids = sorteador(sementeDe(`${semente}:${mes}:ids`));
    const diasDoMes = new Set([...porDia.keys(), ...[...compraNoDia.keys()].filter((dia) => mesDe(dia) === mes)]);
    for (const data of [...diasDoMes].sort()) {
      // Gasto não tem data no futuro; conta fixa que ainda vai vencer, sim, como prevista
      const previsto = data > hoje;
      for (const gasto of (porDia.get(data) ?? []).sort((a, b) => a.hora - b.hora)) {
        if (previsto && gasto.fixa === undefined) continue;
        const daCategoria = categoria.get(gasto.categoria)!;
        const recorrencia = gasto.fixa === undefined ? null : recorrencias[gasto.fixa];
        lancamentos.push({
          id: ids.uuid(),
          tipo: daCategoria.tipo,
          // O previsto tem o valor esperado; o que já foi pago, o de verdade
          valorCentavos: previsto ? recorrencia!.valorCentavos : gasto.centavos,
          data,
          descricao: gasto.descricao,
          categoriaId: daCategoria.id,
          contaId: contas[gasto.forma].id,
          pagoPor: pessoa[gasto.quem],
          status: previsto ? "previsto" : "pago",
          parcela: null,
          tags: gasto.tags ?? [],
          sequencia: sequencia++,
          recorrenciaId: recorrencia?.id ?? null,
        });
      }
      (compraNoDia.get(data) ?? []).forEach(lancarCompra);
    }
  }

  return {
    versao: VERSAO_DEMO,
    familia,
    euId: voce.id,
    membros: [voce, ana],
    categorias,
    contas: [contas.pix, contas.cartao, contas.dinheiro],
    lancamentos,
    proximaSequencia: sequencia,
    convites,
    regras: [],
    recorrencias,
    orcamentos,
    metas,
    movimentosDasMetas,
  };
}
