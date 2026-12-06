import { expect, test } from "@playwright/test";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/**
 * Previsão do mês (Etapa 20): projeção simples na tela inicial ("No ritmo
 * atual, o mês fecha em R$ X") e o registro mês a mês do erro da previsão do
 * dia 15 contra o fechamento real nos Relatórios.
 */
test.describe("na família vazia", () => {
  const DIA_15 = new Date("2026-12-15T12:00:00-03:00");

  test.beforeEach(async ({ page, context }) => {
    await comecarComAFamiliaVazia(context);
    await page.clock.setFixedTime(DIA_15);
  });

  test("tela inicial mostra a projeção simples (ritmo dos variáveis + fixas previstas) e some em mês fechado", async ({
    page,
  }) => {
    // 1. Cadastra uma conta fixa de R$ 200,00 para o dia 20 (entra como prevista)
    await page.goto("/contas-fixas");
    const nova = page.getByRole("region", { name: "Nova conta fixa" });
    await nova.getByLabel("Descrição").fill("Luz");
    await nova.getByLabel("Valor (R$)").fill("200");
    await nova.getByLabel(/todo dia/).selectOption("20");
    await nova.getByRole("button", { name: "Adicionar" }).click();
    await expect(page.getByRole("status")).toContainText("Pronto: Luz entrou nas contas fixas");

    // 2. Lança R$ 150,00 de mercado no dia 15 (dezembro tem 31 dias → +16 dias × R$ 10 = R$ 160)
    await page.goto("/");
    await page.getByLabel("Novo gasto").fill("150 mercado");
    await page.getByLabel("Novo gasto").press("Enter");
    await expect(page.getByText("Gasto salvo.")).toBeVisible();

    // 150 pagos + 160 variáveis restantes + 200 fixa prevista = R$ 510,00
    await expect(page.getByText("No ritmo atual, dezembro fecha em R$ 510,00.")).toBeVisible();

    // Em novembro (mês já fechado), a frase de projeção não aparece
    await page.getByRole("button", { name: "Mês anterior" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Novembro de 2026" })).toBeVisible();
    await expect(page.getByText(/No ritmo atual/)).toHaveCount(0);
  });
});

test.describe("na família de exemplo (aceite da Etapa 20)", () => {
  const DIA_11 = new Date("2026-12-11T12:00:00-03:00");

  test("tela inicial leva à seção de previsão nos Relatórios, com o erro do dia 15 mês a mês", async ({ page }) => {
    await page.clock.setFixedTime(DIA_11);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Dezembro de 2026" })).toBeVisible();
    await expect(page.getByText(/No ritmo atual, dezembro fecha em R\$/)).toBeVisible();

    await page.getByRole("link", { name: "Ver precisão" }).click();
    await expect(page).toHaveURL(/\/relatorios#previsao$/);

    const secao = page.getByRole("region", { name: "Previsão do mês" });
    await expect(secao).toBeVisible();
    await expect(secao).toContainText(/No ritmo atual, dezembro fecha em/);
    await expect(secao).toContainText("Erro da previsão do dia 15 mês a mês");
    await expect(secao).toContainText("Nov/26");
    await expect(secao).toContainText("Out/26");
    await expect(secao).toContainText("Set/26");
    await expect(secao).toContainText("Ago/26");
    await expect(secao).toContainText("Jul/26");
    await expect(secao).toContainText(/Média: R\$/);
  });
});
