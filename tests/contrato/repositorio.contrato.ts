import { beforeEach, expect, it } from "vitest";
import { CATEGORIAS_PADRAO } from "@/lib/dados/categorias-padrao";
import type { Lancamento, NovaRecorrencia, NovoLancamento, Repositorio } from "@/lib/dados/repositorio";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido/datas";
import { mesDe } from "@/lib/meses";
import { dividirEmParcelas } from "@/lib/cartao";
import { vencimentoNoMes } from "@/lib/recorrencias";

/** Um UUID que não é de nada nesta família. */
const ALHEIO = "7d2b6a3e-1c4f-4e8a-9b0d-5f6e7a8b9c0d";

/**
 * O contrato de todo Repositorio: a mesma suíte roda contra a demo (no npm test)
 * e contra o Supabase local (no CI). Chame dentro de um `describe`.
 *
 * `criar` devolve um repositório de uma família nova, recém-criada, com as
 * categorias padrão, ao menos uma conta, nenhum lançamento e nenhum convite
 * pendente; quem usa é admin, e há mais um membro comum.
 */
export function testarContrato(criar: () => Promise<Repositorio>) {
  let repo: Repositorio;
  let base: NovoLancamento;

  beforeEach(async () => {
    repo = await criar();
    const mercado = (await repo.categorias()).find((categoria) => categoria.nome === "Mercado");
    base = {
      tipo: "despesa",
      valorCentavos: 5_000,
      data: "2026-11-16",
      descricao: "mercado da semana",
      categoriaId: mercado!.id,
    };
  });

  it("conhece a família e quem está usando o app", async () => {
    const familia = await repo.familia();
    const eu = await repo.euMesmo();
    expect(familia.nome.length).toBeGreaterThan(0);
    expect((await repo.membros()).map((membro) => membro.id)).toContain(eu.id);
  });

  it("a família começa com as categorias padrão — 12 de despesa e 3 de receita —, em ordem alfabética", async () => {
    const categorias = (await repo.categorias()).map(({ nome, icone, tipo }) => ({ nome, icone, tipo }));
    const esperado = [...CATEGORIAS_PADRAO].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    expect(categorias).toEqual(esperado);
    expect(categorias.filter((categoria) => categoria.tipo === "receita")).toHaveLength(3);
  });

  it("lança uma receita: volta com o tipo, a categoria de receita e quem recebeu", async () => {
    const eu = await repo.euMesmo();
    const salario = (await repo.categorias()).find((categoria) => categoria.nome === "Salário")!;
    const criado = await repo.criarLancamento({
      ...base,
      tipo: "receita",
      valorCentavos: 350_000,
      descricao: "salário",
      categoriaId: salario.id,
    });
    expect(criado).toMatchObject({ tipo: "receita", categoriaId: salario.id, pagoPor: eu.id, status: "pago" });
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([criado]);
  });

  it("recusa receita em categoria de despesa, e gasto em categoria de receita", async () => {
    const salario = (await repo.categorias()).find((categoria) => categoria.nome === "Salário")!;
    await expect(repo.criarLancamento({ ...base, tipo: "receita" })).rejects.toMatchObject({ codigo: "invalido" });
    await expect(repo.criarLancamento({ ...base, categoriaId: salario.id })).rejects.toMatchObject({
      codigo: "invalido",
    });
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([]);
  });

  it("virar receita só com a categoria junto; os dois juntos, vira", async () => {
    const salario = (await repo.categorias()).find((categoria) => categoria.nome === "Salário")!;
    const criado = await repo.criarLancamento(base);
    await expect(repo.alterarLancamento(criado.id, { tipo: "receita" })).rejects.toMatchObject({ codigo: "invalido" });
    await expect(repo.alterarLancamento(criado.id, { categoriaId: salario.id })).rejects.toMatchObject({
      codigo: "invalido",
    });
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([criado]);

    const receita = await repo.alterarLancamento(criado.id, { tipo: "receita", categoriaId: salario.id });
    expect(receita).toEqual({ ...criado, tipo: "receita", categoriaId: salario.id });
    // E o caminho de volta, como o "desfazer" faz
    expect(await repo.alterarLancamento(criado.id, { tipo: "despesa", categoriaId: base.categoriaId })).toEqual(criado);
  });

  it("o lançamento volta completo: já pago, sem conta, e quem pagou é quem lançou", async () => {
    const eu = await repo.euMesmo();
    const criado = await repo.criarLancamento({ ...base, descricao: "  ifood  " });
    expect(criado).toEqual({
      id: expect.any(String),
      tipo: "despesa",
      valorCentavos: 5_000,
      data: "2026-11-16",
      descricao: "ifood",
      categoriaId: base.categoriaId,
      contaId: null,
      pagoPor: eu.id,
      status: "pago",
      parcela: null,
      tags: [],
    });
  });

  it("as tags voltam normalizadas e sem repetir; mudar troca a lista inteira", async () => {
    const criado = await repo.criarLancamento({ ...base, tags: ["#Viagem Praia", "viagem-praia", "São_João"] });
    expect(criado.tags).toEqual(["viagem-praia", "sao-joao"]);
    const mudado = await repo.alterarLancamento(criado.id, { tags: ["reforma"] });
    expect(mudado).toEqual({ ...criado, tags: ["reforma"] });
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([mudado]);
    expect(await repo.alterarLancamento(criado.id, { tags: [] })).toEqual({ ...criado, tags: [] });
  });

  it("recusa tag vazia, comprida demais ou mais de dez tags, sem mudar nada", async () => {
    await expect(repo.criarLancamento({ ...base, tags: ["#"] })).rejects.toMatchObject({ codigo: "invalido" });
    await expect(repo.criarLancamento({ ...base, tags: ["a".repeat(41)] })).rejects.toMatchObject({
      codigo: "invalido",
    });
    const onze = Array.from({ length: 11 }, (_, i) => `tag-${i}`);
    await expect(repo.criarLancamento({ ...base, tags: onze })).rejects.toMatchObject({ codigo: "invalido" });
    const criado = await repo.criarLancamento({ ...base, tags: ["viagem"] });
    await expect(repo.alterarLancamento(criado.id, { tags: onze })).rejects.toMatchObject({ codigo: "invalido" });
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([criado]);
  });

  it("dá para dizer que ninguém em especial pagou", async () => {
    const criado = await repo.criarLancamento({ ...base, pagoPor: null });
    expect(criado.pagoPor).toBeNull();
  });

  it("o lançamento aparece no mês dele, e só nele", async () => {
    const criado = await repo.criarLancamento({ ...base, data: "2026-11-30" });
    const ids = async (mes: string) => (await repo.lancamentosDoMes(mes)).map((l) => l.id);
    expect(await ids("2026-11")).toEqual([criado.id]);
    expect(await ids("2026-10")).toEqual([]);
    expect(await ids("2026-12")).toEqual([]);
  });

  it("lista o mês do mais recente para o mais antigo; no mesmo dia, o último lançado vem antes", async () => {
    const dia5 = await repo.criarLancamento({ ...base, data: "2026-11-05" });
    const dia20 = await repo.criarLancamento({ ...base, data: "2026-11-20" });
    const outroDia5 = await repo.criarLancamento({ ...base, data: "2026-11-05" });
    const ordem = (await repo.lancamentosDoMes("2026-11")).map((l) => l.id);
    expect(ordem).toEqual([dia20.id, outroDia5.id, dia5.id]);
  });

  it.each([
    ["valor zero", { valorCentavos: 0 }],
    ["centavo quebrado", { valorCentavos: 12.5 }],
    ["valor acima de R$ 10 milhões", { valorCentavos: 1_000_000_001 }],
    ["data que não existe", { data: "2026-02-30" }],
    ["descrição só com espaços", { descricao: "   " }],
  ])("recusa %s", async (_, errado) => {
    await expect(repo.criarLancamento({ ...base, ...errado })).rejects.toMatchObject({
      codigo: "invalido",
    });
  });

  it.each([
    ["categoria", { categoriaId: ALHEIO }],
    ["conta", { contaId: ALHEIO }],
    ["pessoa", { pagoPor: ALHEIO }],
  ])("recusa %s que não é da família", async (_, alheio) => {
    await expect(repo.criarLancamento({ ...base, ...alheio })).rejects.toMatchObject({
      codigo: "invalido",
    });
  });

  it("altera só o que foi pedido", async () => {
    const criado = await repo.criarLancamento(base);
    const conta = (await repo.contas())[0];
    const alterado = await repo.alterarLancamento(criado.id, { valorCentavos: 4_590, contaId: conta.id });
    expect(alterado).toEqual({ ...criado, valorCentavos: 4_590, contaId: conta.id });
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([alterado]);
  });

  it("alterar com valor inválido não muda nada", async () => {
    const criado = await repo.criarLancamento(base);
    await expect(repo.alterarLancamento(criado.id, { valorCentavos: -1 })).rejects.toMatchObject({
      codigo: "invalido",
    });
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([criado]);
  });

  it("exclui o lançamento", async () => {
    const criado = await repo.criarLancamento(base);
    await repo.excluirLancamento(criado.id);
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([]);
  });

  it("alterar sem mudar nada devolve o lançamento como está", async () => {
    const criado = await repo.criarLancamento(base);
    expect(await repo.alterarLancamento(criado.id, {})).toEqual(criado);
  });

  it("mudar a data leva o lançamento para o outro mês", async () => {
    const criado = await repo.criarLancamento(base);
    const movido = await repo.alterarLancamento(criado.id, { data: "2026-10-31" });
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([]);
    expect(await repo.lancamentosDoMes("2026-10")).toEqual([movido]);
  });

  it("desfazer uma exclusão: criar de novo com os mesmos dados devolve o mesmo lançamento, com outro id", async () => {
    const eu = await repo.euMesmo();
    const outraPessoa = (await repo.membros()).find((membro) => membro.id !== eu.id)!;
    const conta = (await repo.contas())[0];
    const criado = await repo.criarLancamento({ ...base, contaId: conta.id, pagoPor: outraPessoa.id });
    await repo.excluirLancamento(criado.id);

    const { id, parcela, ...dados } = criado;
    expect(parcela).toBeNull();
    const devolvido = await repo.criarLancamento(dados);
    expect(devolvido).toEqual({ ...criado, id: expect.any(String) });
    expect(devolvido.id).not.toBe(id);
  });

  it("observar devolve a função que para de observar", async () => {
    const parar = repo.observarLancamentos(() => {});
    expect(parar).toBeTypeOf("function");
    parar();
    parar(); // parar duas vezes não quebra
  });

  it.each([
    ["que não existe", ALHEIO],
    ["que nem é um id", "nao-e-um-id"],
  ])("alterar ou excluir lançamento %s dá nao_encontrado", async (_, id) => {
    await expect(repo.alterarLancamento(id, { valorCentavos: 100 })).rejects.toMatchObject({
      codigo: "nao_encontrado",
    });
    await expect(repo.excluirLancamento(id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });

  it("recusa mês em formato errado", async () => {
    await expect(repo.lancamentosDoMes("2026-13")).rejects.toMatchObject({ codigo: "invalido" });
  });

  it("o admin convida: o convite fica pendente, com o e-mail normalizado", async () => {
    const convite = await repo.convidar({ email: "  Bia@Exemplo.com ", apelido: " Bia " });
    expect(convite).toEqual({
      id: expect.any(String),
      email: "bia@exemplo.com",
      apelido: "Bia",
      papel: "membro",
    });
    expect(await repo.convites()).toEqual([convite]);
  });

  it.each([
    ["e-mail inválido", { email: "bia@", apelido: "Bia" }],
    ["sem apelido", { email: "bia@exemplo.com", apelido: "   " }],
    ["apelido longo demais", { email: "bia@exemplo.com", apelido: "B".repeat(41) }],
  ])("recusa convite com %s", async (_, errado) => {
    await expect(repo.convidar(errado)).rejects.toMatchObject({ codigo: "invalido" });
    expect(await repo.convites()).toEqual([]);
  });

  it("não convida o mesmo e-mail duas vezes", async () => {
    await repo.convidar({ email: "bia@exemplo.com", apelido: "Bia" });
    await expect(repo.convidar({ email: "BIA@exemplo.com", apelido: "Bia" })).rejects.toMatchObject({
      codigo: "invalido",
    });
  });

  it("cancela convite; cancelar o que não existe dá nao_encontrado", async () => {
    const convite = await repo.convidar({ email: "bia@exemplo.com", apelido: "Bia", papel: "admin" });
    await repo.cancelarConvite(convite.id);
    expect(await repo.convites()).toEqual([]);
    for (const id of [convite.id, "nao-e-um-id"]) {
      await expect(repo.cancelarConvite(id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
    }
  });

  it("o admin remove outro membro: o que ele pagou fica sem 'quem pagou'", async () => {
    const eu = await repo.euMesmo();
    expect(eu.papel).toBe("admin");
    const outro = (await repo.membros()).find((membro) => membro.id !== eu.id)!;
    const lancamento = await repo.criarLancamento({ ...base, pagoPor: outro.id });

    await repo.removerMembro(outro.id);
    expect((await repo.membros()).map((membro) => membro.id)).toEqual([eu.id]);
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([{ ...lancamento, pagoPor: null }]);
  });

  it("ninguém remove a si mesmo", async () => {
    const eu = await repo.euMesmo();
    await expect(repo.removerMembro(eu.id)).rejects.toMatchObject({ codigo: "invalido" });
    expect((await repo.membros()).map((membro) => membro.id)).toContain(eu.id);
  });

  it.each([
    ["que não existe", ALHEIO],
    ["que nem é um id", "nao-e-um-id"],
  ])("remover membro %s dá nao_encontrado", async (_, id) => {
    await expect(repo.removerMembro(id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });

  it("a família começa sem regras de categoria", async () => {
    expect(await repo.regras()).toEqual([]);
  });

  it("ensina uma regra, com o termo normalizado", async () => {
    const mercado = base.categoriaId;
    const regra = await repo.salvarRegra("  Seu  Zé ", mercado);
    expect(regra).toEqual({ id: expect.any(String), termo: "seu ze", categoriaId: mercado });
    expect(await repo.regras()).toEqual([regra]);
  });

  it("ensinar de novo o mesmo termo troca a categoria, sem duplicar", async () => {
    const categorias = await repo.categorias();
    const lazer = categorias.find((categoria) => categoria.nome === "Lazer")!;
    const primeira = await repo.salvarRegra("academia", base.categoriaId);
    const corrigida = await repo.salvarRegra("Academia", lazer.id);
    expect(corrigida).toEqual({ id: primeira.id, termo: "academia", categoriaId: lazer.id });
    expect(await repo.regras()).toEqual([corrigida]);
  });

  it.each([
    ["sem termo", "   ", undefined],
    ["com termo longo demais", "a".repeat(61), undefined],
    ["com categoria de fora da família", "ifood", ALHEIO],
  ])("recusa regra %s", async (_, termo, categoriaId) => {
    await expect(repo.salvarRegra(termo, categoriaId ?? base.categoriaId)).rejects.toMatchObject({
      codigo: "invalido",
    });
    expect(await repo.regras()).toEqual([]);
  });

  // ---------------------------------------------------------------------------
  // Contas fixas. O mês é o de hoje, pelo relógio de São Paulo: no Supabase, o
  // do banco; na demo, o do navegador.
  // ---------------------------------------------------------------------------

  const mes = () => mesDe(hojeEmSaoPaulo());

  async function luz(mudancas: Partial<NovaRecorrencia> = {}): Promise<NovaRecorrencia> {
    const contasDaCasa = (await repo.categorias()).find((categoria) => categoria.nome === "Contas da casa")!;
    return { tipo: "despesa", descricao: "luz", valorCentavos: 20_000, dia: 15, categoriaId: contasDaCasa.id, ...mudancas };
  }

  const previstosDoMes = async () =>
    (await repo.lancamentosDoMes(mes())).filter((lancamento) => lancamento.status === "previsto");

  it("a família começa sem contas fixas", async () => {
    expect(await repo.recorrencias()).toEqual([]);
    expect(await repo.gerarPrevistos()).toBe(0);
  });

  it("cria a conta fixa; ao gerar, o previsto do mês aparece no dia do vencimento, uma vez só", async () => {
    const conta = (await repo.contas())[0];
    const eu = await repo.euMesmo();
    const ana = (await repo.membros()).find((membro) => membro.id !== eu.id)!;
    const criada = await repo.criarRecorrencia(await luz({ descricao: "  luz  ", contaId: conta.id, pagoPor: ana.id }));
    expect(criada).toEqual({
      id: expect.any(String),
      ...(await luz()),
      contaId: conta.id,
      pagoPor: ana.id,
    });
    expect(await repo.recorrencias()).toEqual([criada]);
    // Criar não gera: quem gera é a abertura do app
    expect(await previstosDoMes()).toEqual([]);

    expect(await repo.gerarPrevistos()).toBe(1);
    expect(await previstosDoMes()).toEqual([
      {
        id: expect.any(String),
        tipo: "despesa",
        valorCentavos: 20_000,
        data: vencimentoNoMes(mes(), 15),
        descricao: "luz",
        categoriaId: criada.categoriaId,
        contaId: conta.id,
        pagoPor: ana.id,
        status: "previsto",
        parcela: null,
        tags: [],
      },
    ]);
    expect(await repo.gerarPrevistos()).toBe(0);
    expect(await previstosDoMes()).toHaveLength(1);
  });

  it("dia 31 num mês mais curto vence no último dia; a receita fixa gera receita prevista", async () => {
    const salario = (await repo.categorias()).find((categoria) => categoria.nome === "Salário")!;
    await repo.criarRecorrencia(await luz({ dia: 31 }));
    await repo.criarRecorrencia({ tipo: "receita", descricao: "salário", valorCentavos: 420_000, dia: 5, categoriaId: salario.id });
    expect(await repo.gerarPrevistos()).toBe(2);
    const previstos = await previstosDoMes();
    expect(previstos.find((l) => l.descricao === "luz")!.data).toBe(vencimentoNoMes(mes(), 31));
    expect(previstos.find((l) => l.descricao === "salário")).toMatchObject({ tipo: "receita", data: vencimentoNoMes(mes(), 5) });
  });

  it("as contas fixas vêm pelo dia do vencimento", async () => {
    await repo.criarRecorrencia(await luz({ descricao: "luz", dia: 15 }));
    await repo.criarRecorrencia(await luz({ descricao: "internet", dia: 12 }));
    await repo.criarRecorrencia(await luz({ descricao: "água", dia: 20 }));
    expect((await repo.recorrencias()).map((r) => r.descricao)).toEqual(["internet", "luz", "água"]);
  });

  it("previsto apagado não volta no mesmo mês", async () => {
    await repo.criarRecorrencia(await luz());
    await repo.gerarPrevistos();
    const [previsto] = await previstosDoMes();
    await repo.excluirLancamento(previsto.id);
    expect(await repo.gerarPrevistos()).toBe(0);
    expect(await previstosDoMes()).toEqual([]);
  });

  it("marcar como paga: o previsto vira pago, com o valor de verdade", async () => {
    await repo.criarRecorrencia(await luz());
    await repo.gerarPrevistos();
    const [previsto] = await previstosDoMes();
    const pago = await repo.alterarLancamento(previsto.id, { status: "pago", valorCentavos: 18_734 });
    expect(pago).toEqual({ ...previsto, status: "pago", valorCentavos: 18_734 });
    expect(await previstosDoMes()).toEqual([]);
  });

  it("mudar a conta fixa muda o previsto que não foi pago; o pago fica como foi pago", async () => {
    const luzDoMes = await repo.criarRecorrencia(await luz());
    const agua = await repo.criarRecorrencia(await luz({ descricao: "água", dia: 20, valorCentavos: 9_000 }));
    await repo.gerarPrevistos();
    const daAgua = (await previstosDoMes()).find((l) => l.descricao === "água")!;
    const aguaPaga = await repo.alterarLancamento(daAgua.id, { status: "pago", valorCentavos: 8_734 });

    const mudada = await repo.alterarRecorrencia(luzDoMes.id, { valorCentavos: 23_000, dia: 28, descricao: "energia" });
    expect(mudada).toEqual({ ...luzDoMes, valorCentavos: 23_000, dia: 28, descricao: "energia" });
    await repo.alterarRecorrencia(agua.id, { valorCentavos: 10_000 });

    expect(await previstosDoMes()).toEqual([
      expect.objectContaining({ descricao: "energia", valorCentavos: 23_000, data: vencimentoNoMes(mes(), 28) }),
    ]);
    const doMes = await repo.lancamentosDoMes(mes());
    expect(doMes.find((l) => l.id === aguaPaga.id)).toEqual(aguaPaga);
  });

  it("excluir a conta fixa leva o previsto; o que já foi pago fica", async () => {
    const luzDoMes = await repo.criarRecorrencia(await luz());
    const agua = await repo.criarRecorrencia(await luz({ descricao: "água", dia: 20 }));
    await repo.gerarPrevistos();
    const daAgua = (await previstosDoMes()).find((l) => l.descricao === "água")!;
    const aguaPaga = await repo.alterarLancamento(daAgua.id, { status: "pago" });

    await repo.excluirRecorrencia(luzDoMes.id);
    await repo.excluirRecorrencia(agua.id);
    expect(await repo.recorrencias()).toEqual([]);
    expect(await repo.lancamentosDoMes(mes())).toEqual([aguaPaga]);
  });

  it.each([
    ["dia 0", { dia: 0 }],
    ["dia 32", { dia: 32 }],
    ["dia quebrado", { dia: 1.5 }],
    ["valor zero", { valorCentavos: 0 }],
    ["descrição só com espaços", { descricao: "   " }],
    ["categoria de fora da família", { categoriaId: ALHEIO }],
    ["conta de fora da família", { contaId: ALHEIO }],
  ])("recusa conta fixa com %s", async (_, errado) => {
    await expect(repo.criarRecorrencia(await luz(errado))).rejects.toMatchObject({ codigo: "invalido" });
    expect(await repo.recorrencias()).toEqual([]);
  });

  it("receita fixa só com categoria de receita, e gasto fixo só com de despesa", async () => {
    const salario = (await repo.categorias()).find((categoria) => categoria.nome === "Salário")!;
    await expect(repo.criarRecorrencia(await luz({ tipo: "receita" }))).rejects.toMatchObject({ codigo: "invalido" });
    await expect(repo.criarRecorrencia(await luz({ categoriaId: salario.id }))).rejects.toMatchObject({
      codigo: "invalido",
    });
    const criada = await repo.criarRecorrencia(await luz());
    await expect(repo.alterarRecorrencia(criada.id, { tipo: "receita" })).rejects.toMatchObject({ codigo: "invalido" });
    expect(await repo.alterarRecorrencia(criada.id, { tipo: "receita", categoriaId: salario.id })).toMatchObject({
      tipo: "receita",
    });
  });

  it.each([
    ["que não existe", ALHEIO],
    ["que nem é um id", "nao-e-um-id"],
  ])("alterar ou excluir conta fixa %s dá nao_encontrado", async (_, id) => {
    await expect(repo.alterarRecorrencia(id, { valorCentavos: 100 })).rejects.toMatchObject({
      codigo: "nao_encontrado",
    });
    await expect(repo.excluirRecorrencia(id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });

  // --- Parcelas -----------------------------------------------------------------

  /** "600 geladeira 10x", comprada em 16/11: as dez parcelas que a tela manda criar. */
  const geladeira = (quantas = 10, mudancas: Partial<NovoLancamento> = {}): NovoLancamento[] =>
    dividirEmParcelas(60_000, quantas, "2026-11-16").map((parcela) => ({
      ...base,
      descricao: "geladeira",
      valorCentavos: parcela.valorCentavos,
      data: parcela.data,
      ...mudancas,
    }));

  it("compra parcelada: as parcelas voltam na ordem, ligadas pela mesma compra, cada uma no seu mês", async () => {
    const parcelas = await repo.criarParcelas(geladeira(10, { tags: ["casa-nova"] }));
    expect(parcelas.every((p) => p.tags.length === 1 && p.tags[0] === "casa-nova")).toBe(true);
    expect(parcelas.map((p) => p.parcela?.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(parcelas.map((p) => p.parcela?.parcelamentoId)).size).toBe(1);
    expect(parcelas.every((p) => p.parcela?.total === 10 && p.status === "pago")).toBe(true);
    expect(parcelas.map((p) => p.data)).toEqual(dividirEmParcelas(60_000, 10, "2026-11-16").map((p) => p.data));
    // Cada mês tem só a sua parcela
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([parcelas[0]]);
    expect(await repo.lancamentosDoMes("2027-03")).toEqual([parcelas[4]]);
  });

  it("de 2 a 48 parcelas; com uma parcela inválida, não entra nenhuma", async () => {
    await expect(repo.criarParcelas(geladeira(1))).rejects.toMatchObject({ codigo: "invalido" });
    await expect(repo.criarParcelas(geladeira(49))).rejects.toMatchObject({ codigo: "invalido" });
    const comUmaRuim = geladeira(3);
    comUmaRuim[2] = { ...comUmaRuim[2], categoriaId: ALHEIO };
    await expect(repo.criarParcelas(comUmaRuim)).rejects.toMatchObject({ codigo: "invalido" });
    expect(await repo.lancamentosEntre("2026-11-01", "2027-12-31")).toEqual([]);
  });

  it("mudar a compra inteira muda todas as parcelas, e só elas", async () => {
    const lazer = (await repo.categorias()).find((categoria) => categoria.nome === "Lazer")!;
    const conta = (await repo.contas())[0];
    const avulso = await repo.criarLancamento(base);
    const parcelas = await repo.criarParcelas(geladeira(3));
    const compra = parcelas[0].parcela!.parcelamentoId;

    const mudadas = await repo.alterarParcelas(compra, {
      descricao: "tv",
      categoriaId: lazer.id,
      contaId: conta.id,
      tags: ["casa-nova"],
    });
    expect(mudadas).toEqual(
      parcelas.map((parcela) => ({
        ...parcela,
        descricao: "tv",
        categoriaId: lazer.id,
        contaId: conta.id,
        tags: ["casa-nova"],
      })),
    );
    expect(await repo.lancamentosEntre("2026-11-01", "2027-01-31")).toEqual([mudadas[2], mudadas[1], mudadas[0], avulso]);
  });

  it("a compra inteira segue as regras de sempre: categoria de receita, não", async () => {
    const salario = (await repo.categorias()).find((categoria) => categoria.nome === "Salário")!;
    const parcelas = await repo.criarParcelas(geladeira(2));
    await expect(
      repo.alterarParcelas(parcelas[0].parcela!.parcelamentoId, { categoriaId: salario.id }),
    ).rejects.toMatchObject({ codigo: "invalido" });
    expect(await repo.lancamentosEntre("2026-11-01", "2026-12-31")).toEqual([parcelas[1], parcelas[0]]);
  });

  it("uma parcela sozinha muda e sai sem mexer nas outras", async () => {
    const parcelas = await repo.criarParcelas(geladeira(3));
    const terceira = await repo.alterarLancamento(parcelas[2].id, { valorCentavos: 21_000 });
    expect(terceira).toEqual({ ...parcelas[2], valorCentavos: 21_000 });
    await repo.excluirLancamento(parcelas[1].id);
    expect(await repo.lancamentosEntre("2026-11-01", "2027-01-31")).toEqual([terceira, parcelas[0]]);
  });

  it("excluir a compra inteira tira todas as parcelas e devolve o que saiu, para o desfazer", async () => {
    const avulso = await repo.criarLancamento(base);
    const parcelas = await repo.criarParcelas(geladeira(4));
    const excluidas = await repo.excluirParcelas(parcelas[0].parcela!.parcelamentoId);
    expect(excluidas).toEqual(parcelas);
    expect(await repo.lancamentosEntre("2026-11-01", "2027-12-31")).toEqual([avulso]);

    // Desfazer: as mesmas parcelas voltam, numa compra nova
    const comoNova = (l: Lancamento): NovoLancamento => ({
      tipo: l.tipo,
      valorCentavos: l.valorCentavos,
      data: l.data,
      descricao: l.descricao,
      categoriaId: l.categoriaId,
      contaId: l.contaId,
      pagoPor: l.pagoPor,
      status: l.status,
    });
    const devolvidas = await repo.criarParcelas(excluidas.map(comoNova));
    const semIds = (l: Lancamento) => ({ ...comoNova(l), numero: l.parcela?.numero, total: l.parcela?.total });
    expect(devolvidas.map(semIds)).toEqual(parcelas.map(semIds));
    expect(devolvidas[0].parcela?.parcelamentoId).not.toBe(parcelas[0].parcela?.parcelamentoId);
  });

  it.each([
    ["que não existe", ALHEIO],
    ["que nem é um id", "nao-e-um-id"],
  ])("mudar ou excluir uma compra parcelada %s dá nao_encontrado", async (_, id) => {
    await expect(repo.alterarParcelas(id, { descricao: "tv" })).rejects.toMatchObject({ codigo: "nao_encontrado" });
    await expect(repo.excluirParcelas(id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });

  it("lançamentos entre dois dias: os dois inclusive, do mais recente para o mais antigo", async () => {
    const dia = (data: string) => repo.criarLancamento({ ...base, data, descricao: data });
    const [antes, primeiro, meio, ultimo, depois] = [
      await dia("2026-10-31"),
      await dia("2026-11-01"),
      await dia("2026-11-15"),
      await dia("2026-12-02"),
      await dia("2026-12-03"),
    ];
    expect(await repo.lancamentosEntre("2026-11-01", "2026-12-02")).toEqual([ultimo, meio, primeiro]);
    expect(await repo.lancamentosEntre("2026-10-31", "2026-10-31")).toEqual([antes]);
    expect(await repo.lancamentosEntre("2026-12-03", "2027-01-31")).toEqual([depois]);
    await expect(repo.lancamentosEntre("2026-12-02", "2026-11-01")).rejects.toMatchObject({ codigo: "invalido" });
    await expect(repo.lancamentosEntre("2026-11-31", "2026-12-01")).rejects.toMatchObject({ codigo: "invalido" });
  });

  // --- Contas e cartões ---------------------------------------------------------

  it("cria o cartão com o dia de fechamento e o de vencimento; ele entra nas contas, por nome", async () => {
    const eu = await repo.euMesmo();
    const cartao = await repo.criarConta({
      nome: " Nubank ",
      tipo: "cartao",
      donoId: eu.id,
      diaFechamento: 3,
      diaVencimento: 10,
    });
    expect(cartao).toEqual({
      id: expect.any(String),
      nome: "Nubank",
      tipo: "cartao",
      donoId: eu.id,
      diaFechamento: 3,
      diaVencimento: 10,
    });
    const contas = await repo.contas();
    expect(contas).toContainEqual(cartao);
    expect(contas.map((conta) => conta.nome)).toEqual(
      [...contas.map((conta) => conta.nome)].sort((a, b) => a.localeCompare(b, "pt-BR")),
    );
  });

  it("cartão sem os dois dias, conta comum com dias, nome repetido ou dono de fora: recusa", async () => {
    const existente = (await repo.contas())[0];
    const recusa = { codigo: "invalido" };
    await expect(repo.criarConta({ nome: "Nubank", tipo: "cartao", diaFechamento: 3 })).rejects.toMatchObject(recusa);
    await expect(
      repo.criarConta({ nome: "Itaú", tipo: "conta", diaFechamento: 3, diaVencimento: 10 }),
    ).rejects.toMatchObject(recusa);
    await expect(repo.criarConta({ nome: existente.nome, tipo: "dinheiro" })).rejects.toMatchObject(recusa);
    await expect(
      repo.criarConta({ nome: "Nubank", tipo: "cartao", diaFechamento: 3, diaVencimento: 32 }),
    ).rejects.toMatchObject(recusa);
    await expect(
      repo.criarConta({ nome: "Nubank", tipo: "cartao", diaFechamento: 3, diaVencimento: 10, donoId: ALHEIO }),
    ).rejects.toMatchObject(recusa);
  });

  it("muda o cartão; virar conta comum só tirando os dias", async () => {
    const cartao = await repo.criarConta({ nome: "Nubank", tipo: "cartao", diaFechamento: 3, diaVencimento: 10 });
    expect(await repo.alterarConta(cartao.id, { nome: "Roxinho", diaVencimento: 12 })).toEqual({
      ...cartao,
      nome: "Roxinho",
      diaVencimento: 12,
    });
    await expect(repo.alterarConta(cartao.id, { tipo: "conta" })).rejects.toMatchObject({ codigo: "invalido" });
    expect(
      await repo.alterarConta(cartao.id, { tipo: "conta", diaFechamento: null, diaVencimento: null }),
    ).toMatchObject({ tipo: "conta", diaFechamento: null, diaVencimento: null });
  });

  it("excluir a conta deixa os lançamentos e as contas fixas dela, sem conta", async () => {
    const cartao = await repo.criarConta({ nome: "Nubank", tipo: "cartao", diaFechamento: 3, diaVencimento: 10 });
    const gasto = await repo.criarLancamento({ ...base, contaId: cartao.id });
    const fixa = await repo.criarRecorrencia(await luz({ contaId: cartao.id }));
    await repo.excluirConta(cartao.id);
    expect((await repo.contas()).map((conta) => conta.id)).not.toContain(cartao.id);
    expect(await repo.lancamentosDoMes("2026-11")).toEqual([{ ...gasto, contaId: null }]);
    expect(await repo.recorrencias()).toEqual([{ ...fixa, contaId: null }]);
  });

  it.each([
    ["que não existe", ALHEIO],
    ["que nem é um id", "nao-e-um-id"],
  ])("mudar ou excluir conta %s dá nao_encontrado", async (_, id) => {
    await expect(repo.alterarConta(id, { nome: "X" })).rejects.toMatchObject({ codigo: "nao_encontrado" });
    await expect(repo.excluirConta(id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });

  // --- Orçamento por categoria ----------------------------------------------------

  /** A categoria de gasto (ou de receita) pelo nome. */
  async function categoriaPeloNome(nome: string) {
    return (await repo.categorias()).find((categoria) => categoria.nome === nome)!;
  }

  it("a família começa sem orçamentos, sem metas e sem nada guardado", async () => {
    expect(await repo.orcamentos()).toEqual([]);
    expect(await repo.metas()).toEqual([]);
    expect(await repo.movimentosDasMetas()).toEqual([]);
  });

  it("define o limite da categoria num mês; no mesmo mês, troca o valor sem duplicar", async () => {
    const mercado = await categoriaPeloNome("Mercado");
    const definido = await repo.definirOrcamento(mercado.id, "2026-12", 150_000);
    expect(definido).toEqual({ id: expect.any(String), categoriaId: mercado.id, mes: "2026-12", limiteCentavos: 150_000 });
    const trocado = await repo.definirOrcamento(mercado.id, "2026-12", 180_000);
    expect(trocado).toEqual({ ...definido, limiteCentavos: 180_000 });
    expect(await repo.orcamentos()).toEqual([trocado]);
  });

  it("cada mês definido é uma linha, pelo mês; nulo tira o limite daquele mês em diante", async () => {
    const [mercado, lazer] = await Promise.all([categoriaPeloNome("Mercado"), categoriaPeloNome("Lazer")]);
    const fevereiro = await repo.definirOrcamento(mercado.id, "2027-02", null);
    const dezembro = await repo.definirOrcamento(mercado.id, "2026-12", 150_000);
    const doLazer = await repo.definirOrcamento(lazer.id, "2026-12", 40_000);
    expect(fevereiro.limiteCentavos).toBeNull();
    const esperado = [dezembro, doLazer].sort((a, b) => a.categoriaId.localeCompare(b.categoriaId));
    expect(await repo.orcamentos()).toEqual([...esperado, fevereiro]);
  });

  it("limite só de categoria de gasto, desta família, com mês e valor válidos", async () => {
    const [mercado, salario] = await Promise.all([categoriaPeloNome("Mercado"), categoriaPeloNome("Salário")]);
    const recusa = { codigo: "invalido" };
    await expect(repo.definirOrcamento(salario.id, "2026-12", 100_000)).rejects.toMatchObject(recusa);
    await expect(repo.definirOrcamento(ALHEIO, "2026-12", 100_000)).rejects.toMatchObject(recusa);
    for (const mes of ["2026-13", "2026-12-01", "dezembro"]) {
      await expect(repo.definirOrcamento(mercado.id, mes, 100_000)).rejects.toMatchObject(recusa);
    }
    for (const valor of [0, -100, 10.5, 1_000_000_001]) {
      await expect(repo.definirOrcamento(mercado.id, "2026-12", valor)).rejects.toMatchObject(recusa);
    }
    expect(await repo.orcamentos()).toEqual([]);
  });

  it("excluir o limite do mês (o desfazer); o que não existe dá nao_encontrado", async () => {
    const mercado = await categoriaPeloNome("Mercado");
    const novembro = await repo.definirOrcamento(mercado.id, "2026-11", 150_000);
    const dezembro = await repo.definirOrcamento(mercado.id, "2026-12", 180_000);
    await repo.excluirOrcamento(dezembro.id);
    expect(await repo.orcamentos()).toEqual([novembro]);
    await expect(repo.excluirOrcamento(dezembro.id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
    await expect(repo.excluirOrcamento("nao-e-um-id")).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });

  // --- Metas de economia ----------------------------------------------------------

  it("cria a meta: entra no plano no mês de hoje, ou no mês dito; as metas vêm por nome", async () => {
    const viagem = await repo.criarMeta({ nome: " Viagem de julho ", alvoCentavos: 600_000, porMesCentavos: 50_000 });
    expect(viagem).toEqual({
      id: expect.any(String),
      nome: "Viagem de julho",
      alvoCentavos: 600_000,
      porMesCentavos: 50_000,
      desde: mesDe(hojeEmSaoPaulo()),
    });
    const reserva = await repo.criarMeta({
      nome: "Reserva de emergência",
      alvoCentavos: 2_000_000,
      porMesCentavos: 30_000,
      desde: "2026-06",
    });
    expect(reserva.desde).toBe("2026-06");
    expect(await repo.metas()).toEqual([reserva, viagem]);
  });

  it("meta com nome repetido, sem nome ou com valor fora da faixa: recusa", async () => {
    await repo.criarMeta({ nome: "Viagem", alvoCentavos: 600_000, porMesCentavos: 50_000 });
    const recusa = { codigo: "invalido" };
    await expect(repo.criarMeta({ nome: "Viagem", alvoCentavos: 1, porMesCentavos: 1 })).rejects.toMatchObject(recusa);
    await expect(repo.criarMeta({ nome: "  ", alvoCentavos: 1, porMesCentavos: 1 })).rejects.toMatchObject(recusa);
    await expect(repo.criarMeta({ nome: "Carro", alvoCentavos: 0, porMesCentavos: 1 })).rejects.toMatchObject(recusa);
    await expect(repo.criarMeta({ nome: "Carro", alvoCentavos: 1, porMesCentavos: -5 })).rejects.toMatchObject(recusa);
    await expect(
      repo.criarMeta({ nome: "Carro", alvoCentavos: 1, porMesCentavos: 1, desde: "2026-06-01" }),
    ).rejects.toMatchObject(recusa);
    expect(await repo.metas()).toHaveLength(1);
  });

  it("muda o nome, o alvo e o quanto guardar por mês; o nome continua único", async () => {
    const viagem = await repo.criarMeta({ nome: "Viagem", alvoCentavos: 600_000, porMesCentavos: 50_000 });
    const reserva = await repo.criarMeta({ nome: "Reserva", alvoCentavos: 2_000_000, porMesCentavos: 30_000 });
    expect(await repo.alterarMeta(viagem.id, { alvoCentavos: 800_000, porMesCentavos: 60_000 })).toEqual({
      ...viagem,
      alvoCentavos: 800_000,
      porMesCentavos: 60_000,
    });
    await expect(repo.alterarMeta(viagem.id, { nome: "Reserva" })).rejects.toMatchObject({ codigo: "invalido" });
    expect(await repo.alterarMeta(reserva.id, {})).toEqual(reserva);
  });

  it("guarda e tira dinheiro da meta: do mais recente para o mais antigo, o último primeiro no mesmo dia", async () => {
    const viagem = await repo.criarMeta({ nome: "Viagem", alvoCentavos: 600_000, porMesCentavos: 50_000 });
    const primeiro = await repo.movimentarMeta({ metaId: viagem.id, data: "2026-11-06", valorCentavos: 50_000 });
    const segundo = await repo.movimentarMeta({ metaId: viagem.id, data: "2026-12-06", valorCentavos: 50_000 });
    const tirou = await repo.movimentarMeta({ metaId: viagem.id, data: "2026-12-06", valorCentavos: -20_000 });
    expect(primeiro).toEqual({ id: expect.any(String), metaId: viagem.id, data: "2026-11-06", valorCentavos: 50_000 });
    expect(await repo.movimentosDasMetas()).toEqual([tirou, segundo, primeiro]);
  });

  it("movimento de zero, em meta de fora ou com data errada: recusa; excluir é o desfazer", async () => {
    const viagem = await repo.criarMeta({ nome: "Viagem", alvoCentavos: 600_000, porMesCentavos: 50_000 });
    const recusa = { codigo: "invalido" };
    await expect(repo.movimentarMeta({ metaId: viagem.id, data: "2026-12-06", valorCentavos: 0 })).rejects.toMatchObject(recusa);
    await expect(repo.movimentarMeta({ metaId: ALHEIO, data: "2026-12-06", valorCentavos: 100 })).rejects.toMatchObject(recusa);
    await expect(repo.movimentarMeta({ metaId: viagem.id, data: "2026-02-30", valorCentavos: 100 })).rejects.toMatchObject(recusa);

    const guardou = await repo.movimentarMeta({ metaId: viagem.id, data: "2026-12-06", valorCentavos: 50_000 });
    await repo.excluirMovimento(guardou.id);
    expect(await repo.movimentosDasMetas()).toEqual([]);
    await expect(repo.excluirMovimento(guardou.id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });

  it("excluir a meta leva o que foi guardado nela, e só nela", async () => {
    const viagem = await repo.criarMeta({ nome: "Viagem", alvoCentavos: 600_000, porMesCentavos: 50_000 });
    const reserva = await repo.criarMeta({ nome: "Reserva", alvoCentavos: 2_000_000, porMesCentavos: 30_000 });
    await repo.movimentarMeta({ metaId: viagem.id, data: "2026-12-06", valorCentavos: 50_000 });
    const naReserva = await repo.movimentarMeta({ metaId: reserva.id, data: "2026-12-06", valorCentavos: 30_000 });
    await repo.excluirMeta(viagem.id);
    expect(await repo.metas()).toEqual([reserva]);
    expect(await repo.movimentosDasMetas()).toEqual([naReserva]);
  });

  it.each([
    ["que não existe", ALHEIO],
    ["que nem é um id", "nao-e-um-id"],
  ])("mudar ou excluir meta %s dá nao_encontrado", async (_, id) => {
    await expect(repo.alterarMeta(id, { nome: "X" })).rejects.toMatchObject({ codigo: "nao_encontrado" });
    await expect(repo.excluirMeta(id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });

  it("gera o código para ligar o Telegram: seis dígitos, que valem dez minutos", async () => {
    const antes = Date.now();
    const { codigo, expiraEm } = await repo.gerarCodigoTelegram();
    expect(codigo).toMatch(/^\d{6}$/);
    const minutos = (new Date(expiraEm).getTime() - antes) / 60_000;
    // Dez minutos, com folga para o relógio do banco e o do teste
    expect(minutos).toBeGreaterThan(9);
    expect(minutos).toBeLessThan(11);
    // Gerar de novo dá outro (o anterior deixa de valer)
    expect((await repo.gerarCodigoTelegram()).codigo).toMatch(/^\d{6}$/);
  });

  it("uma família recém-criada não tem nenhum Telegram ligado", async () => {
    expect(await repo.vinculosTelegram()).toEqual([]);
  });

  it.each([
    ["que não existe", ALHEIO],
    ["que nem é um id", "nao-e-um-id"],
  ])("desligar um Telegram %s dá nao_encontrado", async (_, id) => {
    await expect(repo.desvincularTelegram(id)).rejects.toMatchObject({ codigo: "nao_encontrado" });
  });
}
