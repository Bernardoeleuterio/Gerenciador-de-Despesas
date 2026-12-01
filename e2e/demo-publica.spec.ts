import { expect, test, type Page } from "@playwright/test";

/**
 * A demo pública como quem chega pela primeira vez: a entrada, a faixa e o
 * aceite da Etapa 8b — nenhuma requisição para fora do próprio app. O relógio
 * fica parado num dia fixo, com o mês cheio de gastos.
 */

// Navegador vazio: ninguém passou pela entrada ainda
test.use({ storageState: { cookies: [], origins: [] } });

const HOJE = new Date("2026-11-28T12:00:00-03:00");
const TEXTO_DA_FAIXA = "Modo demonstração — dados fictícios, nada sai do seu navegador";

async function entrarComoVisitante(page: Page) {
  await page.clock.setFixedTime(HOJE);
  await page.goto("/");
  await expect(page).toHaveURL(/\/entrar$/);
  await page.getByRole("button", { name: "Entrar como visitante" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Novembro de 2026" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
}

test("quem chega vê a entrada, entra como visitante, e Sair volta para ela", async ({ page }) => {
  await entrarComoVisitante(page);
  await expect(page.getByRole("complementary", { name: "Demonstração" })).toHaveText(TEXTO_DA_FAIXA);

  // O navegador lembra: recarregar não volta para a entrada
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Novembro de 2026" })).toBeVisible();

  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  await expect(page.getByRole("button", { name: "Entrar como visitante" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Demonstração" })).toHaveText(TEXTO_DA_FAIXA);
});

test("a faixa fica no alto ao rolar, e o dia preso na lista para logo abaixo dela", async ({ page }) => {
  await entrarComoVisitante(page);
  const faixa = page.getByRole("complementary", { name: "Demonstração" });
  const titulo = page.getByRole("region", { name: "Gastos e receitas do mês" }).locator("h3").nth(2);

  // Rola até o terceiro dia começar 20px acima do fim da faixa: o título dele fica preso
  await titulo.evaluate((h3) => {
    const fimDaFaixa = document.querySelector('[aria-label="Demonstração"]')!.getBoundingClientRect().bottom;
    window.scrollBy(0, h3.parentElement!.parentElement!.getBoundingClientRect().top - (fimDaFaixa - 20));
  });

  const caixaDaFaixa = (await faixa.boundingBox())!;
  expect(caixaDaFaixa.y).toBe(0);
  const topoDoTitulo = await titulo.evaluate((h3) => h3.parentElement!.getBoundingClientRect().top);
  expect(topoDoTitulo).toBeCloseTo(caixaDaFaixa.y + caixaDaFaixa.height, 0);
});

test("a demo só conversa com ela mesma: nenhuma requisição para fora (o aceite da Etapa 8b)", async ({
  page,
  baseURL,
}) => {
  const paraFora: string[] = [];
  page.on("request", (requisicao) => {
    const url = new URL(requisicao.url());
    if (url.protocol.startsWith("http") && url.origin !== new URL(baseURL!).origin) paraFora.push(url.href);
  });

  await entrarComoVisitante(page);
  await page.getByLabel("Novo gasto").fill("50 ifood");
  await page.getByLabel("Novo gasto").press("Enter");
  await expect(page.getByText("Gasto salvo.")).toBeVisible();
  await page.getByRole("region", { name: "Gastos e receitas do mês" }).getByRole("button").first().click();
  await page.getByRole("dialog").getByLabel("Descrição", { exact: true }).fill("ifood de sábado");
  await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Alteração salva.")).toBeVisible();
  await page.getByRole("button", { name: "Mês anterior" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Outubro de 2026" })).toBeVisible();
  await page.getByRole("button", { name: "Restaurar dados de exemplo" }).click();
  await page.getByRole("link", { name: "Membros" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Membros da família" })).toBeVisible();

  expect(paraFora).toEqual([]);
});
