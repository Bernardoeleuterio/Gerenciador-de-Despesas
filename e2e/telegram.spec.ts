import { expect, test } from "@playwright/test";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/**
 * A tela "Telegram" na demo (Etapa 17): o código para ligar o Telegram sai
 * igual ao da família, e a tela avisa que não há bot do outro lado. O bot em
 * si roda no servidor, só na família: na demo, o webhook nem existe.
 */
const DIA_2_AS_10H = new Date("2026-12-02T10:00:00-03:00");

test.beforeEach(async ({ page, context }) => {
  await comecarComAFamiliaVazia(context);
  await page.clock.setFixedTime(DIA_2_AS_10H);
});

test("pelo menu, gera o código: seis dígitos, o comando para o bot e até quando vale", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Telegram" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Telegram" })).toBeVisible();
  await expect(page.getByText("Na demonstração não há bot de verdade")).toBeVisible();
  await expect(page.getByText("Ninguém da família ligou o Telegram ainda.")).toBeVisible();

  await page.getByRole("button", { name: "Gerar código" }).click();
  const codigo = page.getByRole("status").filter({ hasText: "Código" });
  await expect(codigo).toContainText(/Código: \d{3} \d{3}/);
  const digitos = (await codigo.locator("p").first().innerText()).replace(/\D/g, "");
  await expect(codigo).toContainText(`Mande para o bot: /vincular ${digitos}`);
  await expect(codigo).toContainText("Vale até 10:10.");

  // Gerar de novo troca o código na tela
  await expect(page.getByRole("button", { name: "Gerar outro código" })).toBeVisible();
});

test("passados os dez minutos, a tela diz que o código venceu", async ({ page }) => {
  await page.clock.install({ time: DIA_2_AS_10H });
  await page.goto("/telegram");
  await page.getByRole("button", { name: "Gerar código" }).click();
  await expect(page.getByText(/Vale até 10:10/)).toBeVisible();
  await page.clock.fastForward("10:05");
  await expect(page.getByText("O código venceu. Gere outro.")).toBeVisible();
  await expect(page.getByText(/Vale até/)).toHaveCount(0);
});

test("na demo, o webhook do Telegram não existe", async ({ request }) => {
  const resposta = await request.post("/api/telegram", { data: { update_id: 1 }, maxRedirects: 0 });
  expect(resposta.status()).toBe(404);
});
