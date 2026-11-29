import { devices, expect, test, type Page } from "@playwright/test";
import { ENDERECO_DA_DEMO, visitanteQueJaEntrou } from "./visitante";

/**
 * A demo como quem visita encontra: seis meses de uma família de exemplo.
 * O relógio do navegador fica parado num dia fixo — com a mesma semente e o
 * mesmo dia, os dados são sempre os mesmos.
 */
const HOJE = new Date("2026-11-28T12:00:00-03:00");

function linha(page: Page, texto: string) {
  return page.getByRole("region", { name: "Lista de gastos" }).getByRole("listitem").filter({ hasText: texto });
}

/** O total do mês na tela, em centavos — depois que a busca do mês terminou. */
async function totalDoMes(page: Page): Promise<number> {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  const texto = await page.getByRole("region", { name: "Gasto no mês" }).getByText(/^R\$/).first().innerText();
  return Number(texto.replace(/[^\d,]/g, "").replace(",", ""));
}

async function abrir(page: Page) {
  await page.clock.setFixedTime(HOJE);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Novembro de 2026");
}

test("a demo abre com seis meses de gastos de uma família de exemplo", async ({ page }) => {
  await abrir(page);
  for (const mes of ["Novembro", "Outubro", "Setembro", "Agosto", "Julho", "Junho"]) {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${mes} de 2026`);
    // Um mês de família de verdade: mais de R$ 4.000, com aluguel e mercado
    expect(await totalDoMes(page)).toBeGreaterThan(400_000);
    await expect(linha(page, "mercado").first()).toBeVisible();
    await page.getByRole("button", { name: "Mês anterior" }).click();
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Maio de 2026");
  await expect(page.getByText("Nenhum gasto em maio de 2026.")).toBeVisible();
});

test("Restaurar dados de exemplo volta tudo ao começo; Desfazer devolve o que se fez", async ({ page }) => {
  await abrir(page);
  const doExemplo = await totalDoMes(page);
  await page.getByLabel("Novo gasto").fill("50 ifood do visitante");
  await page.getByLabel("Novo gasto").press("Enter");
  await expect(linha(page, "ifood do visitante")).toBeVisible();
  expect(await totalDoMes(page)).toBe(doExemplo + 5_000);

  await page.getByRole("button", { name: "Restaurar dados de exemplo" }).click();
  await expect(page.getByText("Dados de exemplo restaurados.")).toBeVisible();
  await expect(linha(page, "ifood do visitante")).toHaveCount(0);
  expect(await totalDoMes(page)).toBe(doExemplo);

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Restauração desfeita.")).toBeVisible();
  await expect(linha(page, "ifood do visitante")).toBeVisible();
  expect(await totalDoMes(page)).toBe(doExemplo + 5_000);
});

test("duas visitas no mesmo dia encontram a mesma família, centavo por centavo", async ({ page, browser }) => {
  await abrir(page);
  // Outro visitante: outro navegador, sem os dados do primeiro
  const outroNavegador = await browser.newContext({
    ...devices["Pixel 7"],
    baseURL: ENDERECO_DA_DEMO,
    storageState: visitanteQueJaEntrou(),
  });
  const outro = await outroNavegador.newPage();
  await abrir(outro);

  expect(await totalDoMes(outro)).toBe(await totalDoMes(page));
  const lista = (pagina: Page) => pagina.getByRole("region", { name: "Lista de gastos" }).innerText();
  expect(await lista(outro)).toBe(await lista(page));
  await outroNavegador.close();
});
