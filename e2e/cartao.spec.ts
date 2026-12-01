import { expect, test, type Locator, type Page } from "@playwright/test";
import { mesDaFatura } from "../src/lib/cartao";
import { CHAVE_DEMO } from "../src/lib/dados/demo";
import type { EstadoDemo } from "../src/lib/dados/estado-demo";
import { hojeEmSaoPaulo } from "../src/lib/lancamento-rapido/datas";
import { nomeDoMes } from "../src/lib/formato";
import { mesDe, mesSeguinte } from "../src/lib/meses";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/** Cartão de crédito e parcelas, no modo demo (Etapa 11). */

function campo(page: Page) {
  return page.getByLabel("Novo gasto");
}

function linha(page: Page, texto: string) {
  return page.getByRole("region", { name: "Gastos e receitas do mês" }).getByRole("listitem").filter({ hasText: texto });
}

function folha(page: Page) {
  return page.getByRole("dialog", { name: "Editar parcela" });
}

async function lancar(page: Page, ...textos: string[]) {
  for (const texto of textos) {
    await campo(page).fill(texto);
    await campo(page).press("Enter");
    await expect(campo(page)).toHaveValue("");
  }
}

function gastoNoMes(page: Page): Locator {
  return page.getByRole("region", { name: "Gasto no mês" }).getByText(/^R\$/).first();
}

/** Escolhe a opção pelo texto (o ícone na frente não importa). */
async function escolher(select: Locator, texto: string) {
  const valor = await select.locator("option", { hasText: texto }).getAttribute("value");
  await select.selectOption(valor!);
}

/** As parcelas guardadas pela demo, da primeira à última: é como se confere o que não está na tela. */
async function parcelasGuardadas(page: Page) {
  const estado = await page.evaluate((chave) => JSON.parse(window.localStorage.getItem(chave)!) as EstadoDemo, CHAVE_DEMO);
  const nomeDa = new Map(estado.categorias.map((categoria) => [categoria.id, categoria.nome]));
  return estado.lancamentos
    .filter((lancamento) => lancamento.parcela !== null)
    .sort((a, b) => a.parcela!.numero - b.parcela!.numero)
    .map((lancamento) => ({
      numero: lancamento.parcela!.numero,
      valorCentavos: lancamento.valorCentavos,
      categoria: nomeDa.get(lancamento.categoriaId),
    }));
}

test.beforeEach(async ({ page, context }) => {
  await comecarComAFamiliaVazia(context);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("'600 geladeira 10x' e Enter: dez parcelas, e no mês só a primeira; Desfazer tira a compra toda", async ({ page }) => {
  await campo(page).fill("600 geladeira 10x");
  await expect(page.getByRole("button", { name: "Parcelas: 10x de R$ 60,00. Trocar" })).toBeVisible();
  await campo(page).press("Enter");

  await expect(page.getByText("Compra salva em 10x de R$ 60,00.")).toBeVisible();
  await expect(linha(page, "geladeira")).toContainText("1/10");
  await expect(linha(page, "geladeira")).toContainText("Moradia");
  await expect(gastoNoMes(page)).toHaveText("R$ 60,00");
  expect((await parcelasGuardadas(page)).map((p) => p.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Compra desfeita.")).toBeVisible();
  await expect(linha(page, "geladeira")).toHaveCount(0);
  expect(await parcelasGuardadas(page)).toEqual([]);
});

test("o chip de parcelas troca a quantidade, ou deixa à vista; R$ 100 em 3x põe os centavos na primeira", async ({ page }) => {
  await campo(page).fill("100 tênis 2x");
  await page.getByRole("button", { name: "Parcelas: 2x de R$ 50,00. Trocar" }).click();
  await page.getByRole("region", { name: "Parcelas" }).getByRole("button", { name: "3x de R$ 33,33" }).click();
  await expect(campo(page)).toBeFocused();
  await campo(page).press("Enter");
  await expect(page.getByText("Compra salva em 3x de R$ 33,33.")).toBeVisible();
  expect((await parcelasGuardadas(page)).map((p) => p.valorCentavos)).toEqual([3_334, 3_333, 3_333]);

  await campo(page).fill("80 roupa 2x");
  await page.getByRole("button", { name: /^Parcelas:/ }).click();
  await page.getByRole("region", { name: "Parcelas" }).getByRole("button", { name: "À vista" }).click();
  await campo(page).press("Enter");
  await expect(page.getByText("Gasto salvo.")).toBeVisible();
  await expect(linha(page, "roupa")).not.toContainText("/");
});

test("editar a parcela: a categoria muda em todas, o valor só nesta; Desfazer volta as duas coisas", async ({ page }) => {
  await lancar(page, "600 geladeira 10x");
  await linha(page, "geladeira").getByRole("button").click();

  await expect(folha(page)).toContainText("Parcela 1 de 10");
  await expect(folha(page).getByLabel("Mudar também nas outras 9 parcelas", { exact: false })).toBeChecked();
  await folha(page).getByLabel("Valor (R$)").fill("70");
  await escolher(folha(page).getByLabel("Categoria", { exact: true }), "Compras e cuidados");
  await folha(page).getByRole("button", { name: "Salvar" }).click();

  await expect(page.getByText("Alteração salva nas 10 parcelas.")).toBeVisible();
  await expect(linha(page, "geladeira")).toContainText("R$ 70,00");
  const mudadas = await parcelasGuardadas(page);
  expect(mudadas.every((p) => p.categoria === "Compras e cuidados")).toBe(true);
  expect(mudadas.map((p) => p.valorCentavos)).toEqual([7_000, ...Array(9).fill(6_000)]);

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Alteração desfeita.")).toBeVisible();
  const desfeitas = await parcelasGuardadas(page);
  expect(desfeitas.every((p) => p.categoria === "Moradia")).toBe(true);
  expect(desfeitas.every((p) => p.valorCentavos === 6_000)).toBe(true);
});

test("desmarcar 'mudar nas outras': a categoria muda só nesta parcela", async ({ page }) => {
  await lancar(page, "600 geladeira 10x");
  await linha(page, "geladeira").getByRole("button").click();
  await folha(page).getByLabel("Mudar também nas outras 9 parcelas", { exact: false }).uncheck();
  await escolher(folha(page).getByLabel("Categoria", { exact: true }), "Compras e cuidados");
  await folha(page).getByRole("button", { name: "Salvar" }).click();

  await expect(page.getByText("Alteração salva.")).toBeVisible();
  const parcelas = await parcelasGuardadas(page);
  expect(parcelas.map((p) => p.categoria)).toEqual(["Compras e cuidados", ...Array(9).fill("Moradia")]);
});

test("excluir só a parcela, ou a compra inteira; Desfazer devolve as dez", async ({ page }) => {
  await lancar(page, "600 geladeira 10x");
  await linha(page, "geladeira").getByRole("button").click();
  await folha(page).getByRole("button", { name: "Excluir a compra inteira (10 parcelas)" }).click();

  await expect(page.getByText("Compra excluída: saíram as 10 parcelas.")).toBeVisible();
  await expect(linha(page, "geladeira")).toHaveCount(0);
  expect(await parcelasGuardadas(page)).toEqual([]);

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Exclusão desfeita.")).toBeVisible();
  await expect(linha(page, "geladeira")).toContainText("1/10");
  expect((await parcelasGuardadas(page)).map((p) => p.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  // Só a parcela: as outras nove ficam
  await linha(page, "geladeira").getByRole("button").click();
  await folha(page).getByRole("button", { name: "Excluir parcela" }).click();
  await expect(linha(page, "geladeira")).toHaveCount(0);
  expect((await parcelasGuardadas(page)).map((p) => p.numero)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("receita não entra parcelada: dá para salvar de uma vez", async ({ page }) => {
  await campo(page).fill("+600 venda 3x");
  await expect(page.getByText("Receita não entra parcelada.")).toBeVisible();
  await page.getByRole("button", { name: "Salvar R$ 600,00 de uma vez" }).click();
  await expect(page.getByText("Receita salva.")).toBeVisible();
  expect(await parcelasGuardadas(page)).toEqual([]);
});

test("Cartões: cadastrar o cartão e ver a compra na fatura em que ela vai ser cobrada", async ({ page }) => {
  await page.getByRole("link", { name: "Cartões" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Cartões" })).toBeVisible();

  // Fecha dia 25 e vence dia 5: a fatura que vence num mês fechou no anterior
  const novo = page.getByRole("region", { name: "Novo cartão" });
  await novo.getByLabel("Nome").fill("Nubank");
  await novo.getByLabel("Fatura fecha dia").selectOption("25");
  await novo.getByLabel("Vence dia").selectOption("5");
  await novo.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByText("Pronto: Nubank entrou nos cartões")).toBeVisible();
  const nubank = page.getByRole("region", { name: "Nubank" });
  await expect(nubank).toContainText("Fecha dia 25 e vence dia 5");

  // Uma compra hoje, no Nubank
  await page.getByRole("link", { name: "← Início" }).click();
  await lancar(page, "100 mercado nubank");
  await page.getByRole("link", { name: "Cartões" }).click();

  // A fatura dela vence no mês que as contas do cartão dizem (o que vem ou o outro); as setas chegam lá
  const hoje = hojeEmSaoPaulo();
  const mes = mesDaFatura({ diaFechamento: 25, diaVencimento: 5 }, hoje);
  let mesNaTela = mesDe(hoje);
  await expect(nubank.getByText(/^R\$/).first()).toHaveText("R$ 0,00");
  while (mesNaTela !== mes) {
    await page.getByRole("button", { name: "Próximo mês" }).click();
    mesNaTela = mesSeguinte(mesNaTela);
    await expect(page.getByRole("heading", { level: 2, name: `Faturas de ${nomeDoMes(mesNaTela)}` })).toBeVisible();
  }
  await expect(nubank.getByText(/^R\$/).first()).toHaveText("R$ 100,00");
  await expect(nubank.getByRole("list")).toContainText("mercado");
});

test("Cartões: editar os dias e excluir o cartão; os gastos dele ficam, sem conta", async ({ page }) => {
  await lancar(page, "50 ifood cartão");
  await page.getByRole("link", { name: "Cartões" }).click();
  const cartao = page.getByRole("region", { name: "Cartão de crédito" });
  await expect(cartao).toContainText("Fecha dia 3 e vence dia 10");

  await cartao.getByRole("button", { name: "Editar Cartão de crédito" }).click();
  const folhaDoCartao = page.getByRole("dialog", { name: "Editar cartão" });
  await folhaDoCartao.getByLabel("Fatura fecha dia").selectOption("5");
  await folhaDoCartao.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Alteração salva. As faturas já seguem os dias novos.")).toBeVisible();
  await expect(cartao).toContainText("Fecha dia 5 e vence dia 10");

  await cartao.getByRole("button", { name: "Editar Cartão de crédito" }).click();
  await folhaDoCartao.getByRole("button", { name: "Excluir" }).click();
  await folhaDoCartao.getByRole("button", { name: "Excluir" }).click();
  await expect(page.getByText("Cartão de crédito saiu dos cartões.")).toBeVisible();
  await expect(page.getByText("Nenhum cartão ainda.")).toBeVisible();

  await page.getByRole("link", { name: "← Início" }).click();
  await expect(linha(page, "ifood")).toContainText("R$ 50,00");
});
