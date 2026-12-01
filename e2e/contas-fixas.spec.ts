import { expect, test, type Page } from "@playwright/test";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/**
 * Contas fixas, no modo demo (Etapa 10): cadastrar, ver a do mês a pagar,
 * marcar como paga com o valor de verdade — e o aceite: o mês vira e as
 * contas fixas aparecem sozinhas, previstas. O relógio fica parado num dia
 * fixo, para "vence amanhã" ser sempre amanhã.
 */
const DIA_14 = new Date("2026-12-14T12:00:00-03:00");

function contasDoMes(page: Page) {
  return page.getByRole("region", { name: "Contas do mês" });
}

function aPagar(page: Page) {
  return page.getByRole("list", { name: "A pagar" });
}

function lista(page: Page) {
  return page.getByRole("region", { name: "Gastos e receitas do mês" });
}

function gastoNoMes(page: Page) {
  return page.getByRole("region", { name: "Gasto no mês" }).getByText(/^R\$/).first();
}

async function criarContaFixa(page: Page, conta: { descricao: string; valor: string; dia: number; receita?: boolean }) {
  const nova = page.getByRole("region", { name: "Nova conta fixa" });
  if (conta.receita) await nova.getByText("Receita", { exact: true }).click();
  await nova.getByLabel("Descrição").fill(conta.descricao);
  await nova.getByLabel("Valor (R$)").fill(conta.valor);
  await nova.getByLabel(/todo dia/).selectOption(String(conta.dia));
  await nova.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByRole("status")).toContainText(`Pronto: ${conta.descricao} entrou nas contas fixas`);
}

async function abrirContasFixas(page: Page) {
  await page.goto("/contas-fixas");
  await expect(page.getByRole("heading", { level: 1, name: "Contas fixas" })).toBeVisible();
}

async function voltarParaOInicio(page: Page) {
  await page.getByRole("link", { name: "← Início" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/de 20\d\d$/);
}

test.beforeEach(async ({ page, context }) => {
  await comecarComAFamiliaVazia(context);
  await page.clock.setFixedTime(DIA_14);
});

test("cadastrar uma conta fixa: a deste mês já aparece a pagar, e não conta no gasto", async ({ page }) => {
  await abrirContasFixas(page);
  await expect(page.getByText(/^Nenhuma conta fixa ainda/)).toBeVisible();

  // A categoria acompanha a descrição
  const nova = page.getByRole("region", { name: "Nova conta fixa" });
  await nova.getByLabel("Descrição").fill("luz");
  await expect(nova.getByLabel("Categoria")).toHaveValue(
    (await nova.locator("option", { hasText: "Contas da casa" }).getAttribute("value"))!,
  );
  await nova.getByLabel("Descrição").fill("");
  await criarContaFixa(page, { descricao: "luz", valor: "200", dia: 15 });

  const linha = page.getByRole("list").filter({ hasText: "luz" });
  await expect(linha).toContainText("Todo dia 15");
  await expect(linha).toContainText("R$ 200,00");

  await voltarParaOInicio(page);
  await expect(aPagar(page).getByRole("listitem")).toHaveCount(1);
  await expect(aPagar(page)).toContainText("luz");
  await expect(aPagar(page)).toContainText("Vence amanhã");
  await expect(aPagar(page)).toContainText("R$ 200,00");
  await expect(gastoNoMes(page)).toHaveText("R$ 0,00");
  // Previsto não entra na lista do dia a dia
  await expect(page.getByText(/^Nenhum gasto ainda neste mês/)).toBeVisible();
});

test("marcar como paga, com o valor que veio; Desfazer volta a conta para a pagar", async ({ page }) => {
  await abrirContasFixas(page);
  await criarContaFixa(page, { descricao: "luz", valor: "200", dia: 15 });
  await voltarParaOInicio(page);

  await aPagar(page).getByRole("button", { name: /luz/ }).click();
  const folha = page.getByRole("dialog", { name: "Conta a pagar" });
  await expect(folha).toContainText("Vence amanhã");
  await expect(folha.getByLabel("Valor (R$)")).toHaveValue("200,00");
  await expect(folha.getByLabel("Paga em")).toHaveValue("2026-12-14");
  await folha.getByLabel("Valor (R$)").fill("187,34");
  await folha.getByRole("button", { name: "Marcar como paga" }).click();

  await expect(page.getByText("Conta paga.")).toBeVisible();
  await expect(contasDoMes(page)).toHaveCount(0);
  await expect(lista(page).getByRole("listitem").filter({ hasText: "luz" })).toContainText("R$ 187,34");
  await expect(gastoNoMes(page)).toHaveText("R$ 187,34");

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Alteração desfeita.")).toBeVisible();
  await expect(aPagar(page)).toContainText("R$ 200,00");
  await expect(gastoNoMes(page)).toHaveText("R$ 0,00");
});

test("o que venceu, vence hoje ou amanhã vem primeiro, em destaque", async ({ page }) => {
  await abrirContasFixas(page);
  await criarContaFixa(page, { descricao: "spotify", valor: "21,90", dia: 20 });
  await criarContaFixa(page, { descricao: "água", valor: "90", dia: 15 });
  await criarContaFixa(page, { descricao: "luz", valor: "200", dia: 14 });
  await criarContaFixa(page, { descricao: "internet", valor: "99,90", dia: 12 });
  await voltarParaOInicio(page);

  await expect(aPagar(page).getByRole("listitem")).toHaveText([
    /internet.*Venceu dia 12/,
    /luz.*Vence hoje/,
    /água.*Vence amanhã/,
    /spotify.*Vence dia 20/,
  ]);
  await expect(page.getByRole("region", { name: "Contas do mês" })).toContainText("R$ 411,80");
});

test("o mês vira e as contas fixas aparecem sozinhas, previstas (o aceite da Etapa 10)", async ({ page }) => {
  await abrirContasFixas(page);
  await criarContaFixa(page, { descricao: "aluguel", valor: "1.800", dia: 10 });
  await criarContaFixa(page, { descricao: "salário", valor: "4.200", dia: 5, receita: true });
  await voltarParaOInicio(page);

  // Dezembro: o aluguel é pago; o salário fica para trás, sem marcar
  await aPagar(page).getByRole("button", { name: /aluguel/ }).click();
  await page.getByRole("dialog", { name: "Conta a pagar" }).getByRole("button", { name: "Marcar como paga" }).click();
  await expect(page.getByText("Conta paga.")).toBeVisible();

  // Janeiro: ninguém lança nada, e as duas estão lá, previstas
  await page.clock.setFixedTime(new Date("2027-01-02T09:00:00-03:00"));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Janeiro de 2027");
  await expect(aPagar(page)).toContainText("aluguel");
  await expect(aPagar(page)).toContainText("Vence dia 10");
  await expect(aPagar(page)).toContainText("R$ 1.800,00");
  const aReceber = page.getByRole("list", { name: "A receber" });
  await expect(aReceber).toContainText("salário");
  await expect(aReceber).toContainText("Previsto para o dia 5");
  await expect(page.getByRole("group", { name: "Saldo do mês" })).toHaveText(
    "Saldo do mês Entrou R$ 0,00 Gastou R$ 0,00 Sobrou R$ 0,00 " +
      "Ainda a receber R$ 4.200,00 Ainda a pagar R$ 1.800,00 Com o previsto, sobra R$ 2.400,00",
    { useInnerText: true },
  );

  // Abrir de novo no mesmo mês não repete nada
  await page.reload();
  await expect(aPagar(page).getByRole("listitem")).toHaveCount(1);
  await expect(aReceber.getByRole("listitem")).toHaveCount(1);
});

test("mudar a conta fixa muda a deste mês, ainda não paga; excluir tira a conta e a deste mês", async ({ page }) => {
  await abrirContasFixas(page);
  await criarContaFixa(page, { descricao: "luz", valor: "200", dia: 15 });

  await page.getByRole("button", { name: /^Editar: luz/ }).click();
  const folha = page.getByRole("dialog", { name: "Editar conta fixa" });
  await folha.getByLabel("Valor (R$)").fill("230");
  await folha.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByRole("status")).toHaveText(/^Alteração salva/);

  await voltarParaOInicio(page);
  await expect(aPagar(page)).toContainText("R$ 230,00");

  await page.getByRole("link", { name: "Contas fixas" }).click();
  await page.getByRole("button", { name: /^Editar: luz/ }).click();
  await page.getByRole("dialog", { name: "Editar conta fixa" }).getByRole("button", { name: "Excluir" }).click();
  await page.getByRole("dialog", { name: "Editar conta fixa" }).getByRole("button", { name: "Excluir" }).click();
  await expect(page.getByRole("status")).toHaveText(/^luz saiu das contas fixas/);
  await expect(page.getByText(/^Nenhuma conta fixa ainda/)).toBeVisible();

  await voltarParaOInicio(page);
  await expect(contasDoMes(page)).toHaveCount(0);
});
