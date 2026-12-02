import { expect, test, type Page } from "@playwright/test";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/**
 * Orçamento por categoria e metas de economia, no modo demo (Etapa 12). O
 * relógio fica parado no dia 16 de dezembro (de 31 dias): no ritmo do mês,
 * até hoje era para ter ido pouco mais da metade do limite.
 */
const DIA_16 = new Date("2026-12-16T12:00:00-03:00");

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

function aviso(page: Page) {
  return page.getByRole("status").filter({ hasText: /\S/ });
}

function categorias(page: Page) {
  return page.getByRole("region", { name: "Limites das categorias" });
}

function linhaDa(page: Page, nome: string) {
  return categorias(page).getByRole("button", { name: new RegExp(`^${nome}`) });
}

async function abrirOrcamento(page: Page) {
  await page.getByRole("link", { name: "Orçamento", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Orçamento" })).toBeVisible();
}

async function voltarParaOInicio(page: Page) {
  await page.getByRole("link", { name: "← Início" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dezembro de 2026");
}

async function definirLimite(page: Page, nome: string, valor: string) {
  await linhaDa(page, nome).click();
  const folha = page.getByRole("dialog", { name: `Limite de ${nome}` });
  await folha.getByLabel("Limite por mês (R$)").fill(valor);
  await folha.getByRole("button", { name: "Salvar" }).click();
  await expect(folha).toBeHidden();
}

async function criarMeta(page: Page, meta: { nome: string; alvo: string; porMes: string }) {
  const nova = page.getByRole("region", { name: "Nova meta" });
  await nova.getByLabel("Nome").fill(meta.nome);
  await nova.getByLabel("Quanto juntar (R$)").fill(meta.alvo);
  await nova.getByLabel("Por mês (R$)").fill(meta.porMes);
  await nova.getByRole("button", { name: "Adicionar" }).click();
  await expect(aviso(page)).toContainText(`Pronto: ${meta.nome} entrou nas metas.`);
}

test.beforeEach(async ({ page, context }) => {
  await comecarComAFamiliaVazia(context);
  await page.clock.setFixedTime(DIA_16);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dezembro de 2026");
});

test("o limite do Mercado: chegar a 80% e passar dele avisa na hora, na tela do mês também", async ({ page }) => {
  await abrirOrcamento(page);
  await expect(categorias(page)).toContainText("Nenhuma categoria com limite em dezembro.");
  await definirLimite(page, "Mercado", "500");
  await expect(aviso(page)).toContainText("Limite de Mercado: R$ 500,00 por mês, de dezembro em diante.");
  await expect(linhaDa(page, "Mercado")).toContainText("Faltam R$ 500,00");
  await expect(linhaDa(page, "Mercado")).toContainText("de R$ 500,00");
  await expect(linhaDa(page, "Lazer")).toContainText("Sem limite");

  await voltarParaOInicio(page);
  const doMes = page.getByRole("region", { name: "Orçamento do mês" });
  await lancar(page, "300 mercado");
  await expect(aviso(page)).toHaveText(/^Gasto salvo\.\s*Desfazer$/);

  await lancar(page, "120 mercado");
  await expect(aviso(page)).toContainText("Mercado chegou a 84% do limite.");
  await expect(doMes).toContainText("R$ 420,00 de R$ 500,00");
  await expect(doMes).toContainText("Mercado: 84% do limite, faltam R$ 80,00");

  await lancar(page, "100 mercado");
  await expect(aviso(page)).toContainText("Mercado passou do limite em R$ 20,00.");
  await expect(doMes).toContainText("Mercado: passou R$ 20,00 do limite");

  // Desfazer volta o gasto (e o aviso de lá não se repete)
  await aviso(page).getByRole("button", { name: "Desfazer" }).click();
  await expect(aviso(page)).toContainText("Gasto desfeito.");
  await expect(doMes).toContainText("Mercado: 84% do limite");
});

test("o limite vale do mês em diante, até alguém mudar; tirar o limite tem Desfazer", async ({ page }) => {
  await abrirOrcamento(page);
  await definirLimite(page, "Mercado", "500");

  // Janeiro segue o de dezembro; mudar em janeiro não mexe em dezembro
  await page.getByRole("button", { name: "Próximo mês" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Janeiro de 2027" })).toBeVisible();
  await expect(linhaDa(page, "Mercado")).toContainText("de R$ 500,00");
  await linhaDa(page, "Mercado").click();
  const folha = page.getByRole("dialog", { name: "Limite de Mercado" });
  await expect(folha).toContainText("O limite de agora foi definido em dezembro de 2026.");
  await folha.getByLabel("Limite por mês (R$)").fill("600");
  await folha.getByRole("button", { name: "Salvar" }).click();
  await expect(aviso(page)).toContainText("Limite de Mercado: R$ 600,00 por mês, de janeiro em diante.");
  await expect(linhaDa(page, "Mercado")).toContainText("de R$ 600,00");

  await page.getByRole("button", { name: "Mês anterior" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Dezembro de 2026" })).toBeVisible();
  await expect(linhaDa(page, "Mercado")).toContainText("de R$ 500,00");
  await linhaDa(page, "Mercado").click();
  await expect(folha).toContainText("Vale só em dezembro de 2026: em janeiro, já tem outro limite definido.");

  await folha.getByRole("button", { name: "Tirar o limite" }).click();
  await expect(aviso(page)).toContainText("Mercado ficou sem limite de dezembro em diante.");
  await expect(linhaDa(page, "Mercado")).toContainText("Sem limite");
  await aviso(page).getByRole("button", { name: "Desfazer" }).click();
  await expect(aviso(page)).toContainText("Alteração desfeita.");
  await expect(linhaDa(page, "Mercado")).toContainText("de R$ 500,00");
});

test("o ritmo do mês: no dia 16 de 31, o esperado é 16/31 do limite", async ({ page }) => {
  await abrirOrcamento(page);
  await definirLimite(page, "Mercado", "3100");
  await voltarParaOInicio(page);
  await lancar(page, "1000 mercado");
  await expect(page.getByRole("region", { name: "Orçamento do mês" })).toContainText(
    "O gasto está R$ 600,00 abaixo do ritmo: até o dia 16 de 31, o esperado era R$ 1.600,00.",
  );
  await lancar(page, "700 mercado");
  await expect(page.getByRole("region", { name: "Orçamento do mês" })).toContainText(
    "O gasto está R$ 100,00 acima do ritmo",
  );
});

test("renda com destino: a renda do mês, menos os limites e o que vai para as metas", async ({ page }) => {
  await abrirOrcamento(page);
  const renda = page.getByRole("region", { name: "Renda com destino" });
  await expect(renda).toContainText("Nenhuma renda lançada em dezembro.");

  await voltarParaOInicio(page);
  await lancar(page, "+5000 salário");
  await abrirOrcamento(page);
  await definirLimite(page, "Mercado", "1.500");
  await criarMeta(page, { nome: "Viagem", alvo: "3000", porMes: "500" });
  await expect(renda.getByRole("term")).toHaveText(["Renda do mês", "Limites das categorias", "Metas", "Sem destino"]);
  await expect(renda.getByRole("definition")).toHaveText(["R$ 5.000,00", "R$ 1.500,00", "R$ 500,00", "R$ 3.000,00"]);

  // Destino demais para a renda
  await definirLimite(page, "Moradia", "4000");
  await expect(renda.getByRole("term").last()).toHaveText("Passou da renda");
  await expect(renda.getByRole("definition").last()).toHaveText("R$ 1.000,00");
});

test("metas: guardar, tirar, quanto falta e quando chega lá; excluir tem Desfazer", async ({ page }) => {
  await abrirOrcamento(page);
  await expect(page.getByRole("region", { name: "Metas de economia" })).toContainText("Nenhuma meta ainda.");
  await criarMeta(page, { nome: "Viagem", alvo: "3000", porMes: "500" });
  const viagem = page.getByRole("article", { name: "Viagem" });
  await expect(viagem).toContainText("R$ 0,00 de R$ 3.000,00");
  await expect(viagem).toContainText("Faltam R$ 3.000,00. Guardando R$ 500,00 por mês, chega lá em maio de 2027.");
  await expect(viagem).toContainText("Em dezembro: nada guardado ainda.");

  // Guardar: o valor já vem com o que falta no mês
  await viagem.getByRole("button", { name: "Guardar em Viagem" }).click();
  const guardar = page.getByRole("dialog", { name: "Guardar em Viagem" });
  await expect(guardar.getByLabel("Valor (R$)")).toHaveValue("500,00");
  await guardar.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(aviso(page)).toContainText("R$ 500,00 guardados em Viagem.");
  await expect(viagem).toContainText("R$ 500,00 de R$ 3.000,00");
  await expect(viagem).toContainText("Em dezembro: guardou R$ 500,00 de R$ 500,00.");
  await expect(viagem).toContainText("chega lá em maio de 2027");

  // Tirar: não mais do que tem
  await viagem.getByRole("button", { name: "Tirar de Viagem" }).click();
  const tirar = page.getByRole("dialog", { name: "Tirar de Viagem" });
  await tirar.getByLabel("Valor (R$)").fill("1000");
  await tirar.getByRole("button", { name: "Tirar", exact: true }).click();
  await expect(tirar.getByRole("alert")).toHaveText("Na meta só tem R$ 500,00.");
  await tirar.getByLabel("Valor (R$)").fill("200");
  await tirar.getByRole("button", { name: "Tirar", exact: true }).click();
  await expect(aviso(page)).toContainText("R$ 200,00 tirados de Viagem.");
  await expect(viagem).toContainText("R$ 300,00 de R$ 3.000,00");

  // Excluir, e o Desfazer traz de volta com o que foi guardado
  await viagem.getByRole("button", { name: "Editar Viagem" }).click();
  const editar = page.getByRole("dialog", { name: "Editar meta" });
  await editar.getByRole("button", { name: "Excluir" }).click();
  await editar.getByRole("button", { name: "Excluir" }).click();
  await expect(aviso(page)).toContainText("Viagem saiu das metas.");
  await expect(viagem).toHaveCount(0);
  await aviso(page).getByRole("button", { name: "Desfazer" }).click();
  await expect(aviso(page)).toContainText("Exclusão desfeita.");
  await expect(viagem).toContainText("R$ 300,00 de R$ 3.000,00");
});

test("meta alcançada: chegou lá, e o que falta é zero", async ({ page }) => {
  await abrirOrcamento(page);
  await criarMeta(page, { nome: "Celular novo", alvo: "1200", porMes: "400" });
  const meta = page.getByRole("article", { name: "Celular novo" });
  await meta.getByRole("button", { name: "Guardar em Celular novo" }).click();
  const guardar = page.getByRole("dialog", { name: "Guardar em Celular novo" });
  await guardar.getByLabel("Valor (R$)").fill("1200");
  await guardar.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(meta).toContainText("R$ 1.200,00 de R$ 1.200,00");
  await expect(meta).toContainText("Chegou lá!");
  await expect(meta).not.toContainText("Faltam");
});
