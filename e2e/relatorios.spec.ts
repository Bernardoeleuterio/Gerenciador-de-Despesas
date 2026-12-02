import { expect, test, type Locator, type Page } from "@playwright/test";
import { familiaDeExemplo } from "../src/lib/dados/exemplo";
import { formatarReais } from "../src/lib/formato";
import { agruparPorSemana, gastoPorMes, resumir } from "../src/lib/resumo";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/** Os relatórios (Etapa 14), no modo demo. */

/** Como a tela escreve o valor (sem o espaço que não quebra, para comparar com o texto). */
function reais(centavos: number): string {
  return formatarReais(centavos).replace(/\u00a0/g, " ");
}

function itemDa(lista: Locator, nome: string) {
  return lista.getByRole("listitem").filter({ hasText: nome }).first();
}

async function abrirRelatorios(page: Page) {
  await page.getByRole("link", { name: "Relatórios", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Relatórios" })).toBeVisible();
}

test.describe("na família de exemplo", () => {
  const HOJE = "2026-11-28";

  test("aceite: os números dos relatórios são os mesmos da tela do mês — os dois saem do resumo.ts", async ({ page }) => {
    const exemplo = familiaDeExemplo(HOJE);
    const doMes = exemplo.lancamentos.filter((lancamento) => lancamento.data.startsWith("2026-11"));
    const resumo = resumir(doMes);
    const nomeDaCategoria = new Map(exemplo.categorias.map((categoria) => [categoria.id, categoria.nome]));
    const apelido = new Map(exemplo.membros.map((membro) => [membro.id, membro.apelido]));
    const nomeDaPessoa = (membroId: string | null) => (membroId === null ? "Ninguém em especial" : apelido.get(membroId)!);

    await page.clock.setFixedTime(new Date(`${HOJE}T12:00:00-03:00`));
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Novembro de 2026");

    // A tela do mês
    await expect(page.getByRole("region", { name: "Gasto no mês" }).getByText(/^R\$/).first()).toHaveText(
      reais(resumo.despesasCentavos),
    );
    await page.getByRole("button", { name: /^Mais \d+ categorias$/ }).click();
    const doInicio = page.getByRole("list", { name: "Por categoria" });
    for (const { categoriaId, totalCentavos } of resumo.porCategoria) {
      await expect(itemDa(doInicio, nomeDaCategoria.get(categoriaId)!)).toContainText(reais(totalCentavos));
    }
    for (const { membroId, totalCentavos } of resumo.porPessoa) {
      await expect(itemDa(page.getByRole("list", { name: "Por pessoa" }), nomeDaPessoa(membroId))).toContainText(
        reais(totalCentavos),
      );
    }

    // Os relatórios: os mesmos números
    await abrirRelatorios(page);
    await expect(page.getByRole("region", { name: "Gasto em novembro" })).toContainText(reais(resumo.despesasCentavos));
    const porCategoria = page.getByRole("list", { name: "Por categoria" });
    for (const { categoriaId, totalCentavos } of resumo.porCategoria) {
      await expect(itemDa(porCategoria, nomeDaCategoria.get(categoriaId)!)).toContainText(reais(totalCentavos));
    }
    for (const { membroId, totalCentavos } of resumo.porPessoa) {
      await expect(itemDa(page.getByRole("list", { name: "Por pessoa" }), nomeDaPessoa(membroId))).toContainText(
        reais(totalCentavos),
      );
    }
    const nomeDaConta = new Map(exemplo.contas.map((conta) => [conta.id, conta.nome]));
    for (const { contaId, totalCentavos } of resumo.porConta) {
      const nome = contaId === null ? "Sem conta" : nomeDaConta.get(contaId)!;
      await expect(itemDa(page.getByRole("list", { name: "Por conta ou cartão" }), nome)).toContainText(reais(totalCentavos));
    }

    // As semanas: cada uma com o seu gasto, e somadas dão o mês
    const semanas = agruparPorSemana(exemplo.lancamentos, "2026-11", HOJE);
    expect(semanas.reduce((total, semana) => total + semana.despesasCentavos, 0)).toBe(resumo.despesasCentavos);
    const porSemana = page.getByRole("region", { name: "Por semana" });
    for (const semana of semanas) {
      const dia = Number(semana.inicio.slice(8, 10));
      await expect(porSemana.getByRole("listitem").filter({ hasText: new RegExp(`^${dia} (a|de)`) }).first()).toContainText(
        reais(semana.despesasCentavos),
      );
    }

    // A evolução: a coluna e a tabela de cada mês, com o gasto do mês
    const meses = gastoPorMes(exemplo.lancamentos, ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    await page.getByText("Ver os números", { exact: true }).click();
    const tabela = page.getByRole("table", { name: "Gasto de cada mês" });
    for (const { mes, despesasCentavos } of meses) {
      const nome = { "07": "Julho", "08": "Agosto", "09": "Setembro", "10": "Outubro", "11": "Novembro" }[mes.slice(5)]!;
      await expect(tabela.getByRole("row", { name: new RegExp(`^${nome} de 2026`) })).toContainText(reais(despesasCentavos));
      const ateHoje = mes === "2026-11" ? ", até hoje" : "";
      await expect(page.getByRole("button", { name: `${nome} de 2026${ateHoje}: ${reais(despesasCentavos)}` })).toBeVisible();
    }
  });
});

test.describe("na família vazia", () => {
  test.beforeEach(async ({ page, context }) => {
    await comecarComAFamiliaVazia(context);
    await page.clock.setFixedTime(new Date("2026-12-16T12:00:00-03:00"));
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dezembro de 2026");
  });

  async function lancar(page: Page, ...textos: string[]) {
    for (const texto of textos) {
      await page.getByLabel("Novo gasto").fill(texto);
      await page.getByLabel("Novo gasto").press("Enter");
      await expect(page.getByLabel("Novo gasto")).toHaveValue("");
    }
  }

  test("o mês que não acabou se compara com o anterior até o mesmo dia", async ({ page }) => {
    // Em novembro: R$ 80 até o dia 16, e R$ 50 depois dele
    await lancar(page, "80 mercado 10/11", "50 mercado 20/11", "100 mercado");
    await abrirRelatorios(page);
    const gasto = page.getByRole("region", { name: "Gasto em dezembro" });
    await expect(gasto).toContainText("R$ 100,00");
    await expect(gasto).toContainText("Até hoje, R$ 20,00 a mais que até o dia 16 de novembro (+25%).");
    await expect(itemDa(page.getByRole("list", { name: "Por categoria" }), "Mercado")).toContainText(
      "R$ 20,00 a mais que até o dia 16 de novembro.",
    );

    // Novembro inteiro, pela coluna do gráfico
    await page.getByRole("button", { name: "Novembro de 2026: R$ 130,00" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Novembro de 2026" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Gasto em novembro" })).toContainText(
      "Sem lançamentos em outubro para comparar.",
    );
    await page.getByRole("button", { name: "Voltar para dezembro" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Dezembro de 2026" })).toBeVisible();
  });

  test("o que tem data depois de hoje conta no mês, mas não na comparação; o mês que não chegou não se compara", async ({
    page,
  }) => {
    // R$ 300 em 3x desde 20 de novembro: R$ 100 em novembro, dezembro (dia 20, depois de hoje) e janeiro
    await lancar(page, "300 geladeira 20/11 3x", "15 farmácia 5/11", "30 padaria");
    await abrirRelatorios(page);
    const gasto = page.getByRole("region", { name: "Gasto em dezembro" });
    await expect(gasto).toContainText("R$ 130,00");
    // Até o dia 16 de novembro, só a farmácia: a parcela de novembro é do dia 20
    await expect(gasto).toContainText("Até hoje, R$ 15,00 a mais que até o dia 16 de novembro (+100%).");
    await expect(gasto).toContainText(
      "R$ 100,00 disso tem data depois de hoje, como parcelas. Nas barras, é a parte listrada.",
    );
    const categorias = page.getByRole("list", { name: "Por categoria" });
    await expect(itemDa(categorias, "Moradia")).toContainText("Nada até hoje, nem até o dia 16 de novembro.");
    // A categoria que só teve gasto em novembro aparece zerada, com a diferença
    const saude = itemDa(categorias, "Saúde");
    await expect(saude).toContainText("R$ 0,00");
    await expect(saude).toContainText("R$ 15,00 a menos que até o dia 16 de novembro.");
    await expect(saude).not.toContainText("do gasto do mês");
    await expect(page.getByRole("region", { name: "Por semana" }).getByRole("button", { name: /^14 a 20 de dezembro/ })).toContainText(
      "R$ 130,00",
    );

    await page.getByRole("button", { name: "Próximo mês" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Janeiro de 2027" })).toBeVisible();
    const deJaneiro = page.getByRole("region", { name: "Gasto em janeiro" });
    await expect(deJaneiro).toContainText("R$ 100,00");
    await expect(deJaneiro).toContainText("Janeiro ainda não chegou.");
    await expect(deJaneiro).toContainText("Tudo aqui já tem data marcada, como as parcelas.");
    // Sem comparar com dezembro: nem a frase, nem a legenda da marca
    const porCategoria = page.getByRole("region", { name: "Por categoria" });
    await expect(itemDa(porCategoria.getByRole("list"), "Moradia")).toContainText("R$ 100,00");
    await expect(porCategoria).not.toContainText("dezembro");
    await expect(page.getByRole("button", { name: "Janeiro de 2027: R$ 100,00" })).toHaveAttribute("aria-pressed", "true");
  });

  test("a evolução mostra pelo menos seis meses, e a tabela tem os mesmos números", async ({ page }) => {
    await lancar(page, "100 mercado");
    await abrirRelatorios(page);
    const evolucao = page.getByRole("region", { name: "Evolução do gasto" });
    await expect(evolucao).toContainText("Os últimos 6 meses.");
    await expect(evolucao.getByRole("button", { pressed: true })).toHaveAccessibleName(
      "Dezembro de 2026, até hoje: R$ 100,00",
    );
    await expect(evolucao.getByRole("button")).toHaveCount(6);
    await evolucao.getByText("Ver os números", { exact: true }).click();
    await expect(evolucao.getByRole("row")).toHaveCount(7);
    await expect(evolucao.getByRole("row", { name: /^Dezembro de 2026, até hoje/ })).toContainText("+R$ 100,00");
  });

  test("por semana: de segunda a domingo, a de hoje até hoje, e tocando aparecem os gastos", async ({ page }) => {
    await lancar(page, "40 padaria ontem", "60 ifood", "25 uber 8/12");
    await abrirRelatorios(page);
    const porSemana = page.getByRole("region", { name: "Por semana" });
    // Dezembro de 2026 começa numa terça: a primeira semana vai do dia 1º ao domingo, 6
    await expect(porSemana.getByRole("listitem").first()).toContainText("1 a 6 de dezembro");
    const estaSemana = porSemana.getByRole("button", { name: /^14 a 20 de dezembro/ });
    await expect(estaSemana).toContainText("R$ 100,00");
    // Segunda a quarta (hoje) contra segunda a quarta da semana passada, que tem o uber de terça, dia 8
    await expect(estaSemana).toContainText("Até hoje, R$ 75,00 a mais que nos mesmos dias da semana anterior.");
    await expect(porSemana.getByRole("button", { name: /^7 a 13 de dezembro/ })).toContainText(
      "R$ 25,00 a mais que na semana anterior.",
    );
    await expect(porSemana.getByRole("listitem").filter({ hasText: "21 a 27 de dezembro" })).toContainText(
      "Ainda não chegou.",
    );

    await expect(estaSemana).toHaveAttribute("aria-expanded", "false");
    await estaSemana.click();
    await expect(estaSemana).toHaveAttribute("aria-expanded", "true");
    const gastos = porSemana.getByRole("list", { name: /^Hoje/ });
    await expect(gastos).toContainText("ifood");
    await expect(porSemana.getByRole("list", { name: /^Ontem/ })).toContainText("padaria");
  });
});
