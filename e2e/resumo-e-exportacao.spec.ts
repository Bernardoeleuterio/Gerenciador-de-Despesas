import { readFile } from "node:fs/promises";
import { expect, test, type Download, type Page } from "@playwright/test";
import { familiaDeExemplo } from "../src/lib/dados/exemplo";
import { COLUNAS_DO_CSV } from "../src/lib/exportar";
import { fecharOMes } from "../src/lib/fechamento";
import { formatarReais } from "../src/lib/formato";
import { mesDe } from "../src/lib/meses";
import { fraseDaVariacao } from "../src/lib/relatorios";
import { resumir } from "../src/lib/resumo";

/** O resumo do dia 1 e a exportação em CSV (Etapa 15), no modo demo, com a família de exemplo. */

/** Como a tela escreve: sem o espaço que não quebra do R$, para comparar com o texto. */
function texto(frase: string): string {
  return frase.replace(/\u00a0/g, " ");
}

function reais(centavos: number): string {
  return texto(formatarReais(centavos));
}

async function abrirNoDia(page: Page, momento: string) {
  await page.clock.setFixedTime(new Date(momento));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test.describe("o resumo do dia 1", () => {
  test("aceite: no dia 1, o resumo do mês que fechou aparece sozinho na tela inicial", async ({ page }) => {
    const exemplo = familiaDeExemplo("2026-12-01");
    const fechamento = fecharOMes(exemplo.lancamentos, exemplo.recorrencias, "2026-12")!;
    const novembro = resumir(exemplo.lancamentos.filter((lancamento) => mesDe(lancamento.data) === "2026-11"));
    const nomeDaCategoria = new Map(exemplo.categorias.map((categoria) => [categoria.id, categoria.nome]));
    // O resumo tem os números do resumo.ts, os mesmos da tela do mês
    expect(fechamento.despesasCentavos).toBe(novembro.despesasCentavos);

    await abrirNoDia(page, "2026-12-01T08:00:00-03:00");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dezembro de 2026");
    const resumo = page.getByRole("region", { name: "Resumo de novembro" });
    await expect(resumo).toBeVisible();
    await expect(resumo).toContainText(reais(novembro.despesasCentavos));
    await expect(resumo).toContainText(
      texto(fraseDaVariacao(fechamento.despesasCentavos, fechamento.anteriorCentavos!, "em outubro")),
    );
    const maiores = resumo.getByRole("list", { name: "Onde mais saiu" }).getByRole("listitem");
    await expect(maiores).toHaveCount(3);
    for (const [posicao, { categoriaId, totalCentavos }] of novembro.porCategoria.slice(0, 3).entries()) {
      await expect(maiores.nth(posicao)).toContainText(nomeDaCategoria.get(categoriaId)!);
      await expect(maiores.nth(posicao)).toContainText(reais(totalCentavos));
    }
    const fixas = exemplo.recorrencias.filter((recorrencia) => recorrencia.tipo === "despesa");
    const totalDasFixas = fixas.reduce((soma, recorrencia) => soma + recorrencia.valorCentavos, 0);
    await expect(resumo).toContainText(`Em dezembro, ${fixas.length} contas fixas somam ${reais(totalDasFixas)}.`);

    // Do resumo para os relatórios de novembro, com o mesmo gasto
    await resumo.getByRole("link", { name: "Ver novembro nos relatórios" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Novembro de 2026" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Gasto em novembro" })).toContainText(reais(novembro.despesasCentavos));
    // O pedido sai do endereço: recarregar volta ao mês de hoje
    await expect(page).toHaveURL(/\/relatorios$/);

    // Fechado, o resumo não volta neste aparelho
    await page.getByRole("link", { name: "← Início" }).click();
    await page.getByRole("region", { name: "Resumo de novembro" }).getByRole("button", { name: "Fechar o resumo de novembro" }).click();
    await expect(page.getByRole("region", { name: "Resumo de novembro" })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dezembro de 2026");
    await expect(page.getByRole("region", { name: "Gasto no mês" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Resumo de novembro" })).toHaveCount(0);
  });

  test("do dia 8 em diante, o resumo já não aparece", async ({ page }) => {
    await abrirNoDia(page, "2026-12-08T08:00:00-03:00");
    await expect(page.getByRole("region", { name: "Gasto no mês" })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Resumo de/ })).toHaveCount(0);
  });

  test("o mês vira com o app aberto, e o resumo aparece sem ninguém recarregar", async ({ page }) => {
    await abrirNoDia(page, "2026-11-30T23:50:00-03:00");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Novembro de 2026");
    await expect(page.getByRole("region", { name: /^Resumo de/ })).toHaveCount(0);

    // Meia-noite: o celular acorda no dia 1
    await page.clock.setFixedTime(new Date("2026-12-01T07:00:00-03:00"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dezembro de 2026");
    await expect(page.getByRole("region", { name: "Resumo de novembro" })).toBeVisible();
  });
});

test.describe("exportar em CSV", () => {
  const HOJE = "2026-11-28";

  async function lerCsv(download: Download): Promise<string[]> {
    const csv = await readFile(await download.path(), "utf8");
    // O BOM na frente: sem ele, o Excel troca os acentos
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    return csv.slice(1).replace(/\r\n$/, "").split("\r\n");
  }

  test("o mês e tudo, com os gastos somando o mesmo que a tela", async ({ page }) => {
    const exemplo = familiaDeExemplo(HOJE);
    const doMes = exemplo.lancamentos.filter((lancamento) => mesDe(lancamento.data) === "2026-11");
    await abrirNoDia(page, `${HOJE}T12:00:00-03:00`);
    await page.getByRole("link", { name: "Relatórios", exact: true }).click();
    const exportar = page.getByRole("region", { name: "Exportar" });

    const [doMesBaixado] = await Promise.all([
      page.waitForEvent("download"),
      exportar.getByRole("button", { name: "Baixar novembro" }).click(),
    ]);
    expect(doMesBaixado.suggestedFilename()).toBe("despesas-2026-11.csv");
    const linhas = await lerCsv(doMesBaixado);
    expect(linhas[0]).toBe(COLUNAS_DO_CSV.join(";"));
    // Uma linha por lançamento do mês, também os previstos
    expect(linhas).toHaveLength(doMes.length + 1);
    const gasto = linhas
      .slice(1)
      .map((linha) => linha.split(";"))
      .filter((colunas) => colunas[1] === "Gasto" && colunas[2] === "Pago")
      .reduce((soma, colunas) => soma + Number(colunas[5].replace(",", "")), 0);
    expect(gasto).toBe(resumir(doMes).despesasCentavos);
    await expect(page.getByRole("region", { name: "Gasto em novembro" })).toContainText(reais(gasto));

    const [tudo] = await Promise.all([
      page.waitForEvent("download"),
      exportar.getByRole("button", { name: "Baixar tudo" }).click(),
    ]);
    expect(tudo.suggestedFilename()).toBe(`despesas-tudo-${HOJE}.csv`);
    expect(await lerCsv(tudo)).toHaveLength(exemplo.lancamentos.length + 1);
  });
});
