import { beforeEach, expect, it } from "vitest";
import { CATEGORIAS_PADRAO } from "@/lib/dados/categorias-padrao";
import type { NovaRecorrencia, NovoLancamento, Repositorio } from "@/lib/dados/repositorio";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido/datas";
import { mesDe } from "@/lib/meses";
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
    });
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

    const { id, ...dados } = criado;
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
}
