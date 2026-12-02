import { devices, expect, test, type Page } from "@playwright/test";
import { familiaDeExemplo } from "../src/lib/dados/exemplo";
import { formatarReais } from "../src/lib/formato";
import { ENDERECO_DA_DEMO, visitanteQueJaEntrou } from "./visitante";

/**
 * A demo como quem visita encontra: seis meses de uma família de exemplo.
 * O relógio do navegador fica parado num dia fixo — com a mesma semente e o
 * mesmo dia, os dados são sempre os mesmos.
 */
const HOJE = new Date("2026-11-28T12:00:00-03:00");

function linha(page: Page, texto: string) {
  return page.getByRole("region", { name: "Gastos e receitas do mês" }).getByRole("listitem").filter({ hasText: texto });
}

/** O total do mês na tela, em centavos — depois que a busca do mês terminou. */
async function totalDoMes(page: Page): Promise<number> {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  const texto = await page.getByRole("region", { name: "Gasto no mês" }).getByText(/^R\$/).first().innerText();
  return Number(texto.replace(/[^\d,]/g, "").replace(",", ""));
}

/** O gasto pago de uma categoria do exemplo no mês: a conta feita fora da tela, para conferir a tela. */
function gastoDoExemplo(nome: string, mes: string): number {
  const exemplo = familiaDeExemplo("2026-11-28");
  const categoriaId = exemplo.categorias.find((categoria) => categoria.nome === nome)!.id;
  return exemplo.lancamentos
    .filter((l) => l.categoriaId === categoriaId && l.status === "pago" && l.tipo === "despesa" && l.data.startsWith(mes))
    .reduce((total, l) => total + l.valorCentavos, 0);
}

/** Como a tela escreve o valor (sem o espaço que não quebra, para comparar com o texto). */
function reaisNaTela(centavos: number): string {
  return formatarReais(centavos).replace(/\u00a0/g, " ");
}

/** "R$ 1.234,56" → 123456 */
function centavos(texto: string): number {
  return Number(texto.replace(/[^\d,]/g, "").replace(",", ""));
}

/** O saldo na tela, em centavos: entrou, gastou e o resultado (negativo quando faltou). */
async function lerSaldo(page: Page) {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  const texto = (await page.getByRole("group", { name: "Saldo do mês" }).innerText()).replace(/\s+/g, " ");
  const partes = /Entrou (R\$ [\d.,]+) Gastou (R\$ [\d.,]+) (Sobrou|Faltou) (R\$ [\d.,]+)/.exec(texto);
  if (!partes) throw new Error(`Saldo fora do formato: ${texto}`);
  const [, entrou, gastou, sobrouOuFaltou, resultado] = partes;
  return {
    entrou: centavos(entrou),
    gastou: centavos(gastou),
    resultado: (sobrouOuFaltou === "Faltou" ? -1 : 1) * centavos(resultado),
  };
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

test("todo mês tem o salário do dia 5, e o saldo fecha com a conta: entrou − gastou", async ({ page }) => {
  await abrir(page);
  const meses = ["Novembro", "Outubro", "Setembro", "Agosto", "Julho", "Junho"];
  const faltou: string[] = [];
  for (const mes of meses) {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${mes} de 2026`);
    await expect(linha(page, "salário")).toHaveCount(2);
    const { entrou, gastou, resultado } = await lerSaldo(page);
    expect(entrou).toBeGreaterThanOrEqual(720_000); // os dois salários, e às vezes um freela
    expect(gastou).toBe(await totalDoMes(page));
    expect(resultado).toBe(entrou - gastou);
    if (resultado < 0) faltou.push(mes);
    await page.getByRole("button", { name: "Mês anterior" }).click();
  }
  // Como numa família de verdade, tem mês que sobra e mês que falta
  expect(faltou.length).toBeGreaterThan(0);
  expect(faltou.length).toBeLessThan(meses.length);
});

test("Cartões: a fatura de cada mês é a soma das compras dela, e as parcelas seguem para os meses que vêm", async ({
  page,
}) => {
  await abrir(page);
  await page.getByRole("link", { name: "Cartões" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Faturas de novembro de 2026" })).toBeVisible();
  const cartao = page.getByRole("region", { name: "Cartão de crédito" });
  // Fecha dia 3 e vence dia 10: em 28/11, a de novembro já venceu
  await expect(cartao).toContainText("Venceu em 10/11.");
  await expect(cartao).toContainText("Compras de 3/10 a 2/11.");

  for (const mes of ["novembro", "dezembro", "janeiro"]) {
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const total = centavos(await cartao.getByText(/^R\$/).first().innerText());
    const itens = await cartao.getByRole("listitem").allInnerTexts();
    const soma = itens.reduce((acumulado, item) => {
      const valor = /(−\s?)?R\$\s?([\d.]+,\d{2})\s*$/.exec(item.trim())!;
      return acumulado + (valor[1] ? -1 : 1) * centavos(valor[2]);
    }, 0);
    expect(soma, mes).toBe(total);
    expect(total, mes).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Próximo mês" }).click();
  }
  // A fatura de fevereiro de 2027 ainda tem parcelas de compras feitas antes de hoje
  await expect(page.getByRole("heading", { level: 2, name: "Faturas de fevereiro de 2027" })).toBeVisible();
  await expect(cartao.getByRole("listitem").filter({ hasText: /\d+\/\d+/ }).first()).toBeVisible();
});

test("Orçamento: a renda com destino fecha a conta, cada categoria mostra o gasto do mês, e as metas andam", async ({
  page,
}) => {
  await abrir(page);
  await page.getByRole("link", { name: "Orçamento", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Novembro de 2026" })).toBeVisible();

  // Renda com destino: renda − limites − metas = sem destino
  const renda = page.getByRole("region", { name: "Renda com destino" });
  expect(await renda.getByRole("term").allInnerTexts()).toEqual(["Renda do mês", "Limites das categorias", "Metas", "Sem destino"]);
  const [entra, limites, metas, semDestino] = (await renda.getByRole("definition").allInnerTexts()).map(centavos);
  expect(entra).toBeGreaterThanOrEqual(720_000);
  expect([limites, metas]).toEqual([650_000, 50_000]);
  expect(semDestino).toBe(entra - limites - metas);

  // Cada categoria com limite mostra o gasto do mês dela, o mesmo dos lançamentos do exemplo
  const categorias = page.getByRole("region", { name: "Limites das categorias" });
  for (const nome of ["Moradia", "Mercado", "Transporte"]) {
    await expect(categorias.getByRole("button", { name: new RegExp(`^${nome}`) }), nome).toContainText(
      reaisNaTela(gastoDoExemplo(nome, "2026-11")),
    );
  }
  // O mercado subiu em setembro: em agosto, o limite era o de antes
  await expect(categorias.getByRole("button", { name: /^Mercado/ })).toContainText("de R$ 1.900,00");
  for (let vez = 0; vez < 3; vez++) await page.getByRole("button", { name: "Mês anterior" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Agosto de 2026" })).toBeVisible();
  await expect(categorias.getByRole("button", { name: /^Mercado/ })).toContainText("de R$ 1.700,00");

  // As metas: o que já foi guardado, e o de novembro em dia
  await page.getByRole("button", { name: "Voltar para novembro" }).click();
  const reserva = page.getByRole("article", { name: "Reserva de emergência" });
  // Os R$ 4.500 que já tinha, e R$ 200 por mês de junho a novembro
  await expect(reserva).toContainText("R$ 5.700,00 de R$ 20.000,00");
  await expect(reserva).toContainText("Em novembro: guardou R$ 200,00 de R$ 200,00.");
  await expect(page.getByRole("article", { name: "Viagem de férias" })).toContainText("de R$ 6.000,00");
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
  const lista = (pagina: Page) => pagina.getByRole("region", { name: "Gastos e receitas do mês" }).innerText();
  expect(await lista(outro)).toBe(await lista(page));
  await outroNavegador.close();
});
