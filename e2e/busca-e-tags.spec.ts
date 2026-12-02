import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { buscar } from "../src/lib/busca";
import { familiaDeExemplo, TAG_DA_VIAGEM } from "../src/lib/dados/exemplo";
import { COLUNAS_DO_CSV } from "../src/lib/exportar";
import { formatarReais } from "../src/lib/formato";
import { resumir } from "../src/lib/resumo";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/** A busca, os filtros e as tags (Etapa 16), no modo demo. */

function reais(centavos: number): string {
  return formatarReais(centavos).replace(/\u00a0/g, " ");
}

function campo(page: Page) {
  return page.getByLabel("Novo gasto");
}

async function lancar(page: Page, ...textos: string[]) {
  for (const texto of textos) {
    await campo(page).fill(texto);
    await campo(page).press("Enter");
    await expect(campo(page)).toHaveValue("");
  }
}

async function abrirABusca(page: Page) {
  await page.getByRole("link", { name: "Busca", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Busca" })).toBeVisible();
}

function resultado(page: Page) {
  return page.getByRole("region", { name: "Resultado da busca" });
}

test.describe("na família vazia", () => {
  test.beforeEach(async ({ page, context }) => {
    await comecarComAFamiliaVazia(context);
    await page.clock.setFixedTime(new Date("2026-12-16T12:00:00-03:00"));
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dezembro de 2026");
  });

  test("aceite: os gastos de uma viagem, de categorias e meses diferentes, numa busca só", async ({ page }) => {
    // A tag aparece na prévia enquanto se digita, e sai da descrição
    await campo(page).fill("350 pousada #viagem-praia 10/11");
    await expect(page.getByLabel("Prévia do gasto")).toContainText("#viagem-praia");
    await campo(page).press("Enter");
    await expect(campo(page)).toHaveValue("");
    await lancar(
      page,
      "120 restaurante #viagem-praia 11/11",
      "200 gasolina #viagem-praia 9/11",
      "80 farmácia #Viagem-Praia",
      "50 padaria",
    );
    // Na lista do mês, a tag vai junto da categoria
    const lista = page.getByRole("region", { name: "Gastos e receitas do mês" });
    await expect(lista.getByRole("listitem").filter({ hasText: "farmácia" })).toContainText("Saúde · #viagem-praia");

    await abrirABusca(page);
    const tag = page.getByRole("button", { name: /^#viagem-praia, em 4 lançamentos$/ });
    await tag.click();
    await expect(tag).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Buscar")).toHaveValue("#viagem-praia");
    await expect(resultado(page).getByRole("status")).toHaveText("4 lançamentos.");
    await expect(resultado(page)).toContainText("R$ 750,00");
    for (const gasto of ["pousada", "restaurante", "gasolina", "farmácia"]) {
      await expect(resultado(page).getByRole("listitem").filter({ hasText: gasto })).toHaveCount(1);
    }
    await expect(resultado(page)).not.toContainText("padaria");
    // De categorias diferentes: Lazer, Delivery, Transporte e Saúde
    for (const nome of ["Lazer", "Delivery e restaurantes", "Transporte", "Saúde"]) {
      await expect(resultado(page)).toContainText(nome);
    }

    // Os filtros apertam a busca: só a estrada, ou só este mês
    await page.getByText("Filtros", { exact: true }).click();
    await page.getByLabel("Categoria", { exact: true }).selectOption({ label: "🚗 Transporte" });
    await expect(page.getByText("Filtros (1 em uso)")).toBeVisible();
    await expect(resultado(page).getByRole("status")).toHaveText("1 lançamento.");
    await expect(resultado(page)).toContainText("R$ 200,00");
    await page.getByLabel("Categoria", { exact: true }).selectOption({ label: "Todas" });
    await page.getByLabel("Período").selectOption({ label: "Este mês" });
    await expect(resultado(page).getByRole("status")).toHaveText("1 lançamento.");
    await expect(resultado(page)).toContainText("farmácia");

    // Por palavra, sem acento nem maiúscula
    await page.getByRole("button", { name: "Limpar a busca" }).click();
    await page.getByLabel("Buscar").fill("FARMACIA");
    await expect(resultado(page).getByRole("status")).toHaveText("1 lançamento.");
    await page.getByLabel("Buscar").fill("chuchu");
    await expect(resultado(page).getByRole("status")).toHaveText("Nada encontrado.");
  });

  test("a tag entra pela edição também — e o Desfazer tira", async ({ page }) => {
    await lancar(page, "45 uber");
    const linha = page.getByRole("region", { name: "Gastos e receitas do mês" }).getByRole("listitem").filter({ hasText: "uber" });
    await linha.getByRole("button").click();
    const folha = page.getByRole("dialog", { name: "Editar gasto" });
    await folha.getByLabel("Tags").fill("viagem praia, #Ferias");
    await folha.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Alteração salva.")).toBeVisible();
    await expect(linha).toContainText("Transporte · #viagem #praia #ferias");

    await page.getByRole("button", { name: "Desfazer" }).click();
    await expect(page.getByText("Alteração desfeita.")).toBeVisible();
    await expect(linha).toContainText("Transporte");
    await expect(linha).not.toContainText("#");
  });
});

test.describe("na família de exemplo", () => {
  test("a viagem de julho pelo endereço da busca, com o total do resumo.ts e o CSV", async ({ page }) => {
    const HOJE = "2026-11-28";
    const exemplo = familiaDeExemplo(HOJE);
    const daViagem = buscar(exemplo.lancamentos, { texto: `#${TAG_DA_VIAGEM}` });
    await page.clock.setFixedTime(new Date(`${HOJE}T12:00:00-03:00`));
    await page.goto(`/busca?q=%23${TAG_DA_VIAGEM}`);

    await expect(resultado(page).getByRole("status")).toHaveText(`${daViagem.length} lançamentos.`);
    await expect(resultado(page)).toContainText(reais(resumir(daViagem).despesasCentavos));
    await expect(resultado(page)).toContainText("Sexta, 10 de julho");

    const [baixado] = await Promise.all([
      page.waitForEvent("download"),
      resultado(page).getByRole("button", { name: "Baixar em CSV" }).click(),
    ]);
    expect(baixado.suggestedFilename()).toBe(`despesas-busca-${HOJE}.csv`);
    const linhas = (await readFile(await baixado.path(), "utf8")).slice(1).replace(/\r\n$/, "").split("\r\n");
    expect(linhas[0]).toBe(COLUNAS_DO_CSV.join(";"));
    expect(linhas).toHaveLength(daViagem.length + 1);
    expect(linhas.slice(1).every((linha) => linha.endsWith(`;#${TAG_DA_VIAGEM}`))).toBe(true);
  });
});
