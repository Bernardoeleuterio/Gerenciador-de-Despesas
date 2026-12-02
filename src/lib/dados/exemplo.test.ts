import { describe, expect, it } from "vitest";
import { faturaDoMes, ehCartao, mesDaFatura } from "@/lib/cartao";
import { diaDaSemana } from "@/lib/lancamento-rapido/datas";
import { interpretar } from "@/lib/lancamento-rapido/interpretar";
import { mesDe, mesSeguinte } from "@/lib/meses";
import {
  guardadoNoMes,
  limiteNoMes,
  limitesNoMes,
  orcamentoDasCategorias,
  progressoDaMeta,
  rendaComDestino,
} from "@/lib/orcamento";
import { resumir } from "@/lib/resumo";
import { RepositorioDemo, type Armazenamento } from "./demo";
import type { EstadoDemo } from "./estado-demo";
import { familiaDeExemplo, MESES_DO_EXEMPLO, TAG_DA_VIAGEM } from "./exemplo";
import { validarNovoLancamento } from "./validacao";

const HOJE = "2026-11-28"; // sábado
const MESES = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const exemplo = familiaDeExemplo(HOJE);

const categoria = new Map(exemplo.categorias.map((item) => [item.id, item.nome]));
const tipoDaCategoria = new Map(exemplo.categorias.map((item) => [item.id, item.tipo]));
const doMes = (estado: EstadoDemo, mes: string) => estado.lancamentos.filter((l) => mesDe(l.data) === mes);
/** O mês sem a ordem de criação, que depende de quantos meses vieram antes. */
const semSequencia = (estado: EstadoDemo, mes: string) =>
  doMes(estado, mes).map((lancamento) => ({ ...lancamento, sequencia: undefined }));
const reais = (centavos: number) => centavos / 100;

describe("família de exemplo", () => {
  it("a mesma semente e o mesmo dia dão exatamente os mesmos dados", () => {
    expect(familiaDeExemplo(HOJE)).toEqual(exemplo);
    expect(familiaDeExemplo(HOJE, 7).lancamentos).not.toEqual(exemplo.lancamentos);
  });

  it("família, pessoas, categorias, contas e contas fixas têm os mesmos ids em qualquer dia", () => {
    const outroDia = familiaDeExemplo("2027-03-02");
    for (const parte of ["familia", "euId", "membros", "categorias", "contas", "convites"] as const) {
      expect(outroDia[parte]).toEqual(exemplo[parte]);
    }
    // Só muda até que mês a conta fixa já gerou: o de hoje
    const semGeracao = (estado: EstadoDemo) => estado.recorrencias.map((r) => ({ ...r, geradaAte: undefined }));
    expect(semGeracao(outroDia)).toEqual(semGeracao(exemplo));
    expect(outroDia.recorrencias.every((r) => r.geradaAte === "2027-03-01")).toBe(true);
  });

  it("um mês sai igual em qualquer dia em que a demo abrir", () => {
    const umMesDepois = familiaDeExemplo("2026-12-15");
    expect(semSequencia(umMesDepois, "2026-10")).toEqual(semSequencia(exemplo, "2026-10"));
    // O mês de hoje vai até hoje; depois, continua de onde parou
    const ontem = familiaDeExemplo("2026-11-27");
    expect(semSequencia(ontem, "2026-11")).toEqual(
      semSequencia(exemplo, "2026-11").filter((lancamento) => lancamento.data <= "2026-11-27"),
    );
  });

  it(`${MESES_DO_EXEMPLO} meses: o de hoje, até hoje, e os cinco anteriores`, () => {
    const jaAconteceu = exemplo.lancamentos.filter((lancamento) => lancamento.data <= HOJE);
    expect([...new Set(jaAconteceu.map((lancamento) => mesDe(lancamento.data)))].sort()).toEqual(MESES);
    // Depois de hoje, só o que é para vir: a conta fixa prevista e a parcela que ainda vai cair
    const depois = exemplo.lancamentos.filter((lancamento) => lancamento.data > HOJE);
    expect(depois.length).toBeGreaterThan(0);
    expect(depois.every((lancamento) => lancamento.status === "previsto" || lancamento.parcela !== null)).toBe(true);
  });

  it("tudo passaria pela validação e aponta para o que existe na família", () => {
    const contas = new Set(exemplo.contas.map((conta) => conta.id));
    const membros = new Set(exemplo.membros.map((membro) => membro.id));
    for (const { id, sequencia, recorrenciaId, parcela, ...lancamento } of exemplo.lancamentos) {
      expect(() => validarNovoLancamento(lancamento)).not.toThrow();
      expect(categoria.has(lancamento.categoriaId)).toBe(true);
      // Receita em categoria de receita, gasto em categoria de despesa (a FK do banco)
      expect(tipoDaCategoria.get(lancamento.categoriaId)).toBe(lancamento.tipo);
      expect(lancamento.contaId === null || contas.has(lancamento.contaId)).toBe(true);
      expect(lancamento.pagoPor === null || membros.has(lancamento.pagoPor)).toBe(true);
      expect(recorrenciaId === null || exemplo.recorrencias.some((r) => r.id === recorrenciaId)).toBe(true);
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(sequencia).toBeGreaterThan(0);
      // Parcela, só com as três partes que o banco exige: de 2 a 48, e a parcela dentro delas
      expect(parcela === null || (parcela.total >= 2 && parcela.total <= 48 && parcela.numero >= 1)).toBe(true);
      expect(parcela === null || parcela.numero <= parcela.total).toBe(true);
    }
    expect(new Set(exemplo.lancamentos.map((l) => l.id)).size).toBe(exemplo.lancamentos.length);
    expect(exemplo.proximaSequencia).toBe(exemplo.lancamentos.length + 1);
  });

  it("as descrições são as que alguém digitaria: o parser chega na mesma categoria", () => {
    const catalogo = { categorias: exemplo.categorias, contas: exemplo.contas, regras: [] };
    for (const lancamento of exemplo.lancamentos) {
      // A receita, a pessoa digita com o "+" na frente
      const digitado = lancamento.tipo === "receita" ? `+${lancamento.descricao}` : lancamento.descricao;
      const entendido = interpretar(digitado, HOJE, catalogo);
      expect(entendido.tipo, digitado).toBe(lancamento.tipo);
      const esperada = categoria.get(lancamento.categoriaId) === "Outros" ? null : lancamento.categoriaId;
      expect(entendido.categoriaId, lancamento.descricao).toBe(esperada);
    }
  });
});

describe("família de exemplo: parece de verdade", () => {
  const completos = MESES.slice(0, -1); // o de hoje ainda não acabou
  const descritos = (mes: string, descricao: string) => doMes(exemplo, mes).filter((l) => l.descricao === descricao);

  it.each(completos)("%s: aluguel e condomínio no dia 10, uma vez só", (mes) => {
    for (const conta of ["aluguel", "condomínio"]) {
      expect(descritos(mes, conta).map((l) => l.data)).toEqual([`${mes}-10`]);
    }
  });

  it.each(completos)("%s: mercado todo sábado", (mes) => {
    const mercado = descritos(mes, "mercado");
    expect(mercado.length).toBeGreaterThanOrEqual(4);
    expect(mercado.every((l) => diaDaSemana(l.data) === 6)).toBe(true);
  });

  it.each(MESES)("%s: os dois salários caem no dia 5", (mes) => {
    const salarios = descritos(mes, "salário");
    expect(salarios.map((l) => l.data)).toEqual([`${mes}-05`, `${mes}-05`]);
    expect(new Set(salarios.map((l) => l.pagoPor))).toEqual(new Set(exemplo.membros.map((membro) => membro.id)));
    expect(salarios.every((l) => l.tipo === "receita" && categoria.get(l.categoriaId) === "Salário")).toBe(true);
  });

  it("o saldo varia como o de uma família de verdade: tem mês que sobra e mês que falta", () => {
    const saldos = completos.map((mes) => resumir(doMes(exemplo, mes)).saldoCentavos);
    expect(saldos.some((saldo) => saldo > 0)).toBe(true);
    expect(saldos.some((saldo) => saldo < 0)).toBe(true);
    // Nada absurdo: nem sobra nem falta mais de R$ 2.000
    expect(saldos.every((saldo) => Math.abs(saldo) < 200_000)).toBe(true);
  });

  it.each(completos)("%s: entre R$ 4.500 e R$ 9.000 no mês", (mes) => {
    const total = resumir(doMes(exemplo, mes)).despesasCentavos;
    expect(reais(total)).toBeGreaterThan(4_500);
    expect(reais(total)).toBeLessThan(9_000);
  });

  it("em julho, um fim de semana na praia: gastos de categorias diferentes, todos com a tag da viagem", () => {
    const daViagem = exemplo.lancamentos.filter((l) => l.tags.length > 0);
    expect(daViagem.length).toBe(7);
    expect(daViagem.every((l) => l.tags.length === 1 && l.tags[0] === TAG_DA_VIAGEM)).toBe(true);
    // Julho de 2026: o segundo fim de semana vai da sexta, 10, ao domingo, 12
    expect(new Set(daViagem.map((l) => l.data))).toEqual(new Set(["2026-07-10", "2026-07-11", "2026-07-12"]));
    expect(new Set(daViagem.map((l) => categoria.get(l.categoriaId))).size).toBeGreaterThanOrEqual(4);
    expect(daViagem.every((l) => l.tipo === "despesa" && l.status === "pago")).toBe(true);
  });

  it("delivery é coisa de fim de semana (sexta a domingo)", () => {
    const pratos = new Set(["ifood", "pizza", "hambúrguer", "sushi", "açaí"]);
    const delivery = exemplo.lancamentos.filter((l) => pratos.has(l.descricao));
    expect(delivery.length).toBeGreaterThan(20);
    expect(delivery.every((l) => [5, 6, 0].includes(diaDaSemana(l.data)))).toBe(true);
  });

  it("a conta de luz muda de um mês para o outro", () => {
    const luz = exemplo.lancamentos.filter((l) => l.descricao === "luz").map((l) => l.valorCentavos);
    expect(luz).toHaveLength(MESES_DO_EXEMPLO);
    expect(new Set(luz).size).toBe(MESES_DO_EXEMPLO);
    expect(luz.every((valor) => valor >= 14_000 && valor <= 26_000)).toBe(true);
  });

  it("as duas pessoas pagam coisas, e às vezes ninguém em especial", () => {
    const pagaram = new Set(exemplo.lancamentos.map((l) => l.pagoPor));
    expect(pagaram).toEqual(new Set([...exemplo.membros.map((membro) => membro.id), null]));
  });
});

describe("família de exemplo: as compras parceladas", () => {
  const compras = Map.groupBy(
    exemplo.lancamentos.filter((l) => l.parcela !== null),
    (l) => l.parcela!.parcelamentoId,
  );

  it("tem compra parcelada, e cada uma é como o app faria: no cartão, uma parcela por mês, seguidas", () => {
    expect(compras.size).toBeGreaterThan(0);
    const cartao = exemplo.contas.find(ehCartao)!;
    for (const parcelas of compras.values()) {
      parcelas.sort((a, b) => a.parcela!.numero - b.parcela!.numero);
      expect(parcelas.every((p) => p.contaId === cartao.id && p.descricao === parcelas[0].descricao)).toBe(true);
      // Sem buraco: da primeira que caiu nestes meses até a última, todas
      const numeros = parcelas.map((p) => p.parcela!.numero);
      expect(numeros.at(-1)).toBe(parcelas[0].parcela!.total);
      expect(numeros).toEqual(numeros.map((_, i) => numeros[0] + i));
      for (let i = 1; i < parcelas.length; i++) {
        expect(mesDe(parcelas[i].data)).toBe(mesSeguinte(mesDe(parcelas[i - 1].data)));
        // Só a primeira parcela pode levar os centavos que sobram
        expect(parcelas[i].valorCentavos).toBe(parcelas.at(-1)!.valorCentavos);
      }
    }
  });

  it("parcelas que ainda vêm passam de hoje; e o mês de uma compra antiga sai igual em qualquer dia", () => {
    expect(exemplo.lancamentos.some((l) => l.parcela !== null && l.data > HOJE)).toBe(true);
    const umMesDepois = familiaDeExemplo("2026-12-15");
    const parcelasDe = (estado: EstadoDemo, mes: string) => doMes(estado, mes).filter((l) => l.parcela !== null);
    expect(parcelasDe(umMesDepois, "2026-10").map((l) => l.id)).toEqual(parcelasDe(exemplo, "2026-10").map((l) => l.id));
  });

  it("a fatura do cartão de cada mês soma as compras do período, e cada compra cai na fatura certa", () => {
    const cartao = exemplo.contas.find(ehCartao)!;
    for (const mes of ["2026-08", "2026-09", "2026-10", "2026-11"]) {
      const fatura = faturaDoMes(cartao, mes, exemplo.lancamentos);
      expect(fatura.totalCentavos).toBeGreaterThan(0);
      expect(fatura.lancamentos.every((l) => mesDaFatura(cartao, l.data) === mes)).toBe(true);
      const doCartaoNoMes = exemplo.lancamentos.filter(
        (l) => l.contaId === cartao.id && l.status === "pago" && mesDaFatura(cartao, l.data) === mes,
      );
      expect(fatura.lancamentos).toHaveLength(doCartaoNoMes.length);
    }
  });
});

describe("família de exemplo: as contas fixas", () => {
  const DIA_8 = "2026-12-08";
  const dezembro = familiaDeExemplo(DIA_8);
  const deDezembro = doMes(dezembro, "2026-12");

  it("no mês de hoje, a conta fixa que ainda não venceu está prevista, com o valor esperado", () => {
    const previstos = deDezembro.filter((l) => l.status === "previsto");
    expect(previstos.map((l) => l.descricao)).toEqual([
      "aluguel",
      "condomínio",
      "internet",
      "spotify",
      "luz",
      "celular",
      "água",
    ]);
    expect(previstos.every((l) => l.data > DIA_8 && l.recorrenciaId !== null)).toBe(true);
    // A luz prevista é a esperada; a paga em novembro foi a de verdade
    const conta = (estado: EstadoDemo, descricao: string) => estado.recorrencias.find((r) => r.descricao === descricao)!;
    expect(previstos.find((l) => l.descricao === "luz")!.valorCentavos).toBe(conta(dezembro, "luz").valorCentavos);
    // E depois de hoje só há conta fixa prevista e parcela que ainda vai cair
    expect(deDezembro.filter((l) => l.data > DIA_8).every((l) => l.status === "previsto" || l.parcela !== null)).toBe(
      true,
    );
  });

  it("a que já venceu está paga, ligada à conta fixa; nos meses de antes, todas", () => {
    const pagas = deDezembro.filter((l) => l.status === "pago" && l.recorrenciaId !== null);
    expect(pagas.map((l) => l.descricao).sort()).toEqual(["academia", "curso de inglês", "netflix", "salário", "salário"]);
    const deNovembro = doMes(dezembro, "2026-11").filter((l) => l.recorrenciaId !== null);
    expect(deNovembro).toHaveLength(dezembro.recorrencias.length);
    expect(deNovembro.every((l) => l.status === "pago")).toBe(true);
  });

  it("as contas fixas já geraram o mês de hoje; no mês seguinte, a demo gera as previstas de novo", async () => {
    let hoje = DIA_8;
    const repo = new RepositorioDemo(null, { inicio: "exemplo", hoje: () => hoje });
    expect(await repo.gerarPrevistos()).toBe(0);
    expect(await repo.recorrencias()).toHaveLength(12);

    hoje = "2027-01-03";
    expect(await repo.gerarPrevistos()).toBe(12);
    // Em janeiro, por enquanto, só as contas fixas previstas e as parcelas que caem nele
    const janeiro = await repo.lancamentosDoMes("2027-01");
    expect(janeiro.every((l) => l.status === "previsto" || l.parcela !== null)).toBe(true);
    expect(janeiro.filter((l) => l.status === "previsto")).toHaveLength(12);
    expect(janeiro.find((l) => l.descricao === "aluguel")).toMatchObject({ data: "2027-01-10", valorCentavos: 180_000 });
    expect(await repo.gerarPrevistos()).toBe(0);
  });
});

describe("família de exemplo: o orçamento e as metas", () => {
  const idDa = (nome: string) => exemplo.categorias.find((item) => item.nome === nome)!.id;

  it("os limites valem desde o primeiro mês; o do mercado subiu dois meses atrás, e os meses de antes ficam com o antigo", () => {
    expect(exemplo.orcamentos.every((orcamento) => orcamento.mes === "2026-06" || orcamento.mes === "2026-09")).toBe(true);
    const doMercado = (mes: string) => limiteNoMes(exemplo.orcamentos, idDa("Mercado"), mes)?.limiteCentavos;
    expect(MESES.map(doMercado)).toEqual([170_000, 170_000, 170_000, 190_000, 190_000, 190_000]);
    expect(limitesNoMes(exemplo.orcamentos, "2026-11").size).toBe(6);
    // Categoria de gasto, todas
    expect(exemplo.orcamentos.every((orcamento) => tipoDaCategoria.get(orcamento.categoriaId) === "despesa")).toBe(true);
  });

  it("o orçamento aperta de verdade: em algum mês, alguma categoria passa do limite, e outra fica perto", () => {
    const situacoes = MESES.flatMap((mes) =>
      orcamentoDasCategorias(doMes(exemplo, mes), exemplo.orcamentos, mes, exemplo.categorias)
        .map((linha) => linha.situacao)
        .filter((situacao) => situacao !== null),
    );
    expect(situacoes).toContain("passou");
    expect(situacoes).toContain("perto");
    expect(situacoes).toContain("ok");
  });

  it("com os salários, a renda com destino sobra um pouco: o plano cabe na renda", () => {
    for (const mes of MESES) {
      const conta = rendaComDestino({
        lancamentos: doMes(exemplo, mes),
        orcamentos: exemplo.orcamentos,
        metas: exemplo.metas,
        movimentos: exemplo.movimentosDasMetas,
        mes,
      });
      expect(conta.metasCentavos, mes).toBe(50_000);
      expect(conta.semDestinoCentavos, mes).toBeGreaterThan(0);
    }
  });

  it("todo dia 6, o que cabe em cada meta; a reserva começa com o que já tinha, e nenhuma chega lá ainda", () => {
    const [viagem, reserva] = ["Viagem de férias", "Reserva de emergência"].map(
      (nome) => exemplo.metas.find((meta) => meta.nome === nome)!,
    );
    expect(exemplo.metas.every((meta) => meta.desde === "2026-06")).toBe(true);
    expect(exemplo.movimentosDasMetas.every((movimento) => movimento.data.endsWith("-06"))).toBe(true);
    for (const mes of MESES) {
      expect(guardadoNoMes(reserva.id, exemplo.movimentosDasMetas, mes)).toBe(mes === "2026-06" ? 470_000 : 20_000);
      expect([15_000, 30_000]).toContain(guardadoNoMes(viagem.id, exemplo.movimentosDasMetas, mes));
    }
    for (const meta of [viagem, reserva]) {
      expect(progressoDaMeta(meta, exemplo.movimentosDasMetas, "2026-11").alcancada).toBe(false);
    }
  });

  it("no dia 5, ainda não guardou no mês de hoje; os ids das metas são os mesmos em qualquer dia", () => {
    const dia5 = familiaDeExemplo("2026-12-05");
    expect(dia5.movimentosDasMetas.some((movimento) => mesDe(movimento.data) === "2026-12")).toBe(false);
    expect(dia5.metas.map((meta) => meta.id)).toEqual(exemplo.metas.map((meta) => meta.id));
  });
});

describe("a demo começa com o exemplo", () => {
  class EmMemoria implements Armazenamento {
    readonly itens = new Map<string, string>();
    getItem(chave: string) {
      return this.itens.get(chave) ?? null;
    }
    setItem(chave: string, valor: string) {
      this.itens.set(chave, valor);
    }
  }

  it("sem nada guardado, a demo abre com os seis meses; o mês vem em ordem e fecha com o resumo", async () => {
    const repo = new RepositorioDemo(new EmMemoria(), { inicio: "exemplo", hoje: () => HOJE });
    const novembro = await repo.lancamentosDoMes("2026-11");
    expect(novembro).toHaveLength(doMes(exemplo, "2026-11").length);
    expect(novembro.map((l) => l.data)).toEqual([...novembro.map((l) => l.data)].sort().reverse());
    expect(resumir(novembro).despesasCentavos).toBe(resumir(doMes(exemplo, "2026-11")).despesasCentavos);
    expect(await repo.lancamentosDoMes("2026-05")).toEqual([]);
  });

  it("restaurar volta ao exemplo, e desfazer devolve o que havia", async () => {
    const armazenamento = new EmMemoria();
    const repo = new RepositorioDemo(armazenamento, { inicio: "exemplo", hoje: () => HOJE });
    const [mercado] = await repo.categorias();
    const meu = await repo.criarLancamento({
      tipo: "despesa",
      valorCentavos: 1_234,
      data: HOJE,
      descricao: "o que eu lancei",
      categoriaId: mercado.id,
    });

    const desfazer = repo.restaurarExemplo();
    const ids = async () => (await repo.lancamentosDoMes("2026-11")).map((l) => l.id);
    expect(await ids()).not.toContain(meu.id);
    expect(await ids()).toHaveLength(doMes(exemplo, "2026-11").length);
    // E o que ficou guardado também é o exemplo
    expect(await new RepositorioDemo(armazenamento).lancamentosDoMes("2026-11")).toHaveLength(
      doMes(exemplo, "2026-11").length,
    );

    desfazer();
    expect(await ids()).toContain(meu.id);
    expect(await new RepositorioDemo(armazenamento).lancamentosDoMes("2026-11")).toContainEqual(meu);
  });
});
