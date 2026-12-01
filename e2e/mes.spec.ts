import { expect, test, type Locator, type Page } from "@playwright/test";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/** O mês na tela, no modo demo: os totais, a lista dia a dia, editar e excluir. */

function campo(page: Page) {
  return page.getByLabel("Novo gasto");
}

function lista(page: Page) {
  return page.getByRole("region", { name: "Gastos e receitas do mês" });
}

function linha(page: Page, texto: string) {
  return lista(page).getByRole("listitem").filter({ hasText: texto });
}

function folha(page: Page) {
  return page.getByRole("dialog", { name: "Editar gasto" });
}

async function lancar(page: Page, ...textos: string[]) {
  for (const texto of textos) {
    await campo(page).fill(texto);
    await campo(page).press("Enter");
    await expect(campo(page)).toHaveValue("");
  }
}

/** "R$ 1.234,56" → 123456 */
function centavos(texto: string): number {
  const valor = texto.match(/R\$\s?([\d.]+,\d{2})/);
  if (!valor) throw new Error(`Sem valor em: ${texto}`);
  return Number(valor[1].replaceAll(".", "").replace(",", ""));
}

async function totalDoMes(page: Page): Promise<number> {
  const total = page.getByRole("region", { name: "Gasto no mês" }).getByText(/^R\$/).first();
  return centavos(await total.innerText());
}

/** Escolhe a opção pelo texto (o ícone na frente não importa). */
async function escolher(select: Locator, texto: string) {
  const valor = await select.locator("option", { hasText: texto }).getAttribute("value");
  await select.selectOption(valor!);
}

/** O dia `dia` do mês passado, como o campo de data quer (AAAA-MM-DD), pelo relógio de São Paulo. */
function diaDoMesPassado(dia: number): string {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const [ano, mes] = hoje.split("-").map(Number);
  const anterior = mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
  return `${anterior.ano}-${String(anterior.mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

test.beforeEach(async ({ page, context }) => {
  await comecarComAFamiliaVazia(context);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("o total do mês é a soma da lista, centavo por centavo, e o dia mostra o seu", async ({ page }) => {
  expect(await totalDoMes(page)).toBe(0);
  await lancar(page, "50 ifood", "32,90 farmácia", "120 luz pix", "18 uber");

  expect(await totalDoMes(page)).toBe(22_090);
  const valores = await lista(page).getByRole("listitem").allInnerTexts();
  expect(valores.map(centavos).reduce((soma, valor) => soma + valor, 0)).toBe(22_090);

  // Tudo hoje: o dia soma o mesmo que o mês
  await expect(lista(page).getByRole("heading", { name: "Hoje" })).toBeVisible();
  await expect(lista(page).getByText("Gasto no dia: R$ 220,90")).toBeAttached();

  // Por categoria, do maior para o menor; e por pessoa
  const porCategoria = page.getByRole("list", { name: "Por categoria" }).getByRole("listitem");
  await expect(porCategoria.first()).toContainText("Contas da casa");
  await expect(porCategoria.first()).toContainText("R$ 120,00");
  await expect(page.getByRole("list", { name: "Por pessoa" })).toContainText("Visitante");
});

test("editar: muda valor e categoria; Desfazer volta como era", async ({ page }) => {
  await lancar(page, "50 ifood");
  await linha(page, "ifood").getByRole("button").click();

  await expect(folha(page)).toBeVisible();
  await expect(folha(page).getByLabel("Valor (R$)")).toHaveValue("50,00");
  await folha(page).getByLabel("Valor (R$)").fill("45,50");
  await escolher(folha(page).getByLabel("Categoria", { exact: true }), "Mercado");
  await folha(page).getByRole("button", { name: "Salvar" }).click();

  await expect(folha(page)).toHaveCount(0);
  await expect(page.getByText("Alteração salva.")).toBeVisible();
  await expect(linha(page, "ifood")).toContainText("R$ 45,50");
  await expect(linha(page, "ifood")).toContainText("Mercado");
  expect(await totalDoMes(page)).toBe(4_550);

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Alteração desfeita.")).toBeVisible();
  await expect(linha(page, "ifood")).toContainText("R$ 50,00");
  await expect(linha(page, "ifood")).toContainText("Delivery e restaurantes");
  expect(await totalDoMes(page)).toBe(5_000);
});

test("valor que não é valor não salva: a folha diz o que escrever", async ({ page }) => {
  await lancar(page, "50 ifood");
  await linha(page, "ifood").getByRole("button").click();
  await folha(page).getByLabel("Valor (R$)").fill("cinquenta");
  await folha(page).getByRole("button", { name: "Salvar" }).click();
  await expect(folha(page).getByRole("alert")).toHaveText("Escreva o valor como 50 ou 50,90.");
  await expect(folha(page).getByLabel("Valor (R$)")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(folha(page)).toHaveCount(0);
  await expect(linha(page, "ifood")).toContainText("R$ 50,00");
});

test("excluir tira o gasto e o total; Desfazer traz de volta", async ({ page }) => {
  await lancar(page, "18 uber", "50 ifood");
  await linha(page, "uber").getByRole("button").click();
  await folha(page).getByRole("button", { name: "Excluir" }).click();

  await expect(page.getByText("Gasto excluído.")).toBeVisible();
  await expect(linha(page, "uber")).toHaveCount(0);
  expect(await totalDoMes(page)).toBe(5_000);

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Exclusão desfeita.")).toBeVisible();
  await expect(linha(page, "uber")).toContainText("R$ 18,00");
  expect(await totalDoMes(page)).toBe(6_800);
});

test("mudar o dia para o mês passado leva o gasto para lá, e as setas acham ele", async ({ page }) => {
  // O mês de hoje é o último: gasto não tem data no futuro
  await expect(page.getByRole("button", { name: "Próximo mês" })).toBeDisabled();
  const mesDeHoje = await page.getByRole("heading", { level: 1 }).innerText();

  await lancar(page, "89,90 tênis");
  await linha(page, "tênis").getByRole("button").click();
  await folha(page).getByLabel("Dia", { exact: true }).fill(diaDoMesPassado(15));
  await folha(page).getByRole("button", { name: "Salvar" }).click();

  await expect(page.getByText(/^Gasto movido para /)).toBeVisible();
  await expect(linha(page, "tênis")).toHaveCount(0);
  expect(await totalDoMes(page)).toBe(0);

  await page.getByRole("button", { name: "Mês anterior" }).click();
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(mesDeHoje);
  await expect(linha(page, "tênis")).toContainText("R$ 89,90");
  await expect(lista(page).getByRole("heading", { name: /, 15 de / })).toBeVisible();
  expect(await totalDoMes(page)).toBe(8_990);

  await page.getByRole("button", { name: /^Voltar para / }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(mesDeHoje);
  await expect(page.getByText(/^Nenhum gasto ainda neste mês/)).toBeVisible();
});

test("o que se lança numa aba aparece na outra, sem recarregar", async ({ page, context }) => {
  const outra = await context.newPage();
  await outra.goto("/");
  await expect(outra.getByRole("heading", { level: 1 })).toBeVisible();

  await lancar(page, "75 pizza");
  await expect(linha(outra, "pizza")).toContainText("R$ 75,00");
  expect(await totalDoMes(outra)).toBe(7_500);

  // E o caminho de volta: excluído lá, some daqui
  await linha(outra, "pizza").getByRole("button").click();
  await folha(outra).getByRole("button", { name: "Excluir" }).click();
  await expect(linha(page, "pizza")).toHaveCount(0);
  expect(await totalDoMes(page)).toBe(0);
});
