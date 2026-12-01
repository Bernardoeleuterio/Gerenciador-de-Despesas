import { diaDaSemana } from "@/lib/lancamento-rapido/datas";
import { mesAnterior, mesDe } from "@/lib/meses";
import { sementeDe, sorteador, type Sorteio } from "@/lib/sorteio";
import { CATEGORIAS_PADRAO } from "./categorias-padrao";
import { VERSAO_DEMO, type EstadoDemo, type LancamentoGuardado } from "./estado-demo";
import type { Categoria, Conta, Convite, Membro } from "./repositorio";

/**
 * A família de exemplo da demo: seis meses de gastos que parecem de verdade —
 * salário no dia 5, aluguel no dia 10, mercado todo sábado, delivery no fim de
 * semana, a conta de luz mudando de um mês para o outro.
 *
 * Tudo sai de uma semente: a mesma semente e o mesmo "hoje" dão exatamente os
 * mesmos dados (é o que deixa os prints do README reproduzíveis). Cada mês
 * tem a sua própria semente, então outubro sai sempre igual, em qualquer dia
 * em que a demo abrir.
 *
 * O gerador cresce junto com o app: contas fixas, parcelas e orçamentos
 * entram nas etapas deles.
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
}

function diasNoMes(mes: string): number {
  const [ano, numero] = mes.split("-").map(Number);
  return new Date(Date.UTC(ano, numero, 0)).getUTCDate();
}

/** Um valor qualquer entre `min` e `max` reais, com centavos quebrados (mercado, luz). */
function valor(sorteio: Sorteio, min: number, max: number): number {
  return sorteio.inteiro(min * 100, max * 100);
}

/** Um preço de cardápio entre `min` e `max` reais: termina em ,00, ,50 ou ,90. */
function preco(sorteio: Sorteio, min: number, max: number): number {
  return sorteio.inteiro(min, max - 1) * 100 + sorteio.um([0, 50, 90, 90]);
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

  // Todo mês, no mesmo dia
  lancar(5, { descricao: "academia", categoria: "Saúde", centavos: 10_990, forma: "cartao", quem: "voce", hora: 7 });
  lancar(7, { descricao: "netflix", categoria: "Assinaturas", centavos: 4_490, forma: "cartao", quem: "voce", hora: 9 });
  lancar(8, { descricao: "curso de inglês", categoria: "Educação", centavos: 32_000, forma: "pix", quem: "ana", hora: 10 });
  lancar(10, { descricao: "aluguel", categoria: "Moradia", centavos: 180_000, forma: "pix", quem: "voce", hora: 9 });
  lancar(10, { descricao: "condomínio", categoria: "Moradia", centavos: 42_000, forma: "pix", quem: "voce", hora: 9 });
  lancar(12, { descricao: "internet", categoria: "Contas da casa", centavos: 9_990, forma: "pix", quem: "voce", hora: 9 });
  lancar(14, { descricao: "spotify", categoria: "Assinaturas", centavos: 2_190, forma: "cartao", quem: "ana", hora: 9 });
  lancar(15, { descricao: "luz", categoria: "Contas da casa", centavos: valor(sorteio, 140, 260), forma: "pix", quem: "voce", hora: 10 });
  lancar(18, { descricao: "celular", categoria: "Contas da casa", centavos: 5_999, forma: "cartao", quem: "ana", hora: 9 });
  lancar(20, { descricao: "água", categoria: "Contas da casa", centavos: valor(sorteio, 68, 112), forma: "pix", quem: "voce", hora: 10 });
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

  // O que entra: os dois salários no dia 5 e, de vez em quando, um freela da
  // Ana. (Depois de todos os gastos, para os gastos de cada mês saírem iguais
  // aos de antes das receitas.)
  lancar(5, { descricao: "salário", categoria: "Salário", centavos: 420_000, forma: "pix", quem: "voce", hora: 6 });
  lancar(5, { descricao: "salário", categoria: "Salário", centavos: 300_000, forma: "pix", quem: "ana", hora: 6 });
  if (sorteio.chance(0.5)) {
    lancar(sorteio.inteiro(8, 25), { descricao: "freela", categoria: "Renda extra", centavos: preco(sorteio, 350, 900), forma: "pix", quem: "ana", hora: 18 });
  }

  return porDia;
}

/**
 * A família de exemplo, como a demo guarda: o mês de `hoje` até `hoje`, e os
 * cinco meses anteriores inteiros.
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

  const meses = [mesDe(hoje)];
  while (meses.length < MESES_DO_EXEMPLO) meses.unshift(mesAnterior(meses[0]));

  const lancamentos: LancamentoGuardado[] = [];
  let sequencia = 1;
  for (const mes of meses) {
    const porDia = gastosDoMes(mes, semente);
    const ids = sorteador(sementeDe(`${semente}:${mes}:ids`));
    for (const data of [...porDia.keys()].sort()) {
      if (data > hoje) break; // gasto não tem data no futuro
      for (const gasto of porDia.get(data)!.sort((a, b) => a.hora - b.hora)) {
        const daCategoria = categoria.get(gasto.categoria)!;
        lancamentos.push({
          id: ids.uuid(),
          tipo: daCategoria.tipo,
          valorCentavos: gasto.centavos,
          data,
          descricao: gasto.descricao,
          categoriaId: daCategoria.id,
          contaId: contas[gasto.forma].id,
          pagoPor: pessoa[gasto.quem],
          status: "pago",
          sequencia: sequencia++,
        });
      }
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
  };
}
