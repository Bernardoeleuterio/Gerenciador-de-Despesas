import { expect, test, type Locator, type Page } from "@playwright/test";
import { CHAVE_DEMO } from "../src/lib/dados/demo";
import type { EstadoDemo } from "../src/lib/dados/estado-demo";
import { hojeEmSaoPaulo } from "../src/lib/lancamento-rapido/datas";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/** Receitas e saldo, no modo demo (Etapa 9): lançar, ver o saldo do mês, editar o tipo. */

function campo(page: Page) {
  return page.getByLabel("Novo gasto");
}

function linha(page: Page, texto: string) {
  return page.getByRole("region", { name: "Gastos e receitas do mês" }).getByRole("listitem").filter({ hasText: texto });
}

function saldo(page: Page) {
  return page.getByRole("group", { name: "Saldo do mês" });
}

function folha(page: Page) {
  return page.getByRole("dialog", { name: /^Editar / });
}

async function lancar(page: Page, ...textos: string[]) {
  for (const texto of textos) {
    await campo(page).fill(texto);
    await campo(page).press("Enter");
    await expect(campo(page)).toHaveValue("");
  }
}

/** O gasto do mês em destaque, em texto. */
function gastoNoMes(page: Page): Locator {
  return page.getByRole("region", { name: "Gasto no mês" }).getByText(/^R\$/).first();
}

test.beforeEach(async ({ page, context }) => {
  await comecarComAFamiliaVazia(context);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("'+3500 salário' e Enter: a receita entra na lista com +, e o gasto do mês não muda", async ({ page }) => {
  await campo(page).fill("+3500 salário");
  const previa = page.getByLabel("Prévia da receita");
  await expect(previa.getByRole("button", { name: "Tipo: receita. Trocar para gasto" })).toHaveText("Receita");
  await expect(previa).toContainText("Salário");
  await expect(previa).toContainText("Recebeu: Visitante");
  await campo(page).press("Enter");

  await expect(page.getByText("Receita salva.")).toBeVisible();
  await expect(linha(page, "salário")).toContainText("+ R$ 3.500,00");
  await expect(linha(page, "salário")).toContainText("Salário");
  await expect(gastoNoMes(page)).toHaveText("R$ 0,00");
  await expect(saldo(page)).toHaveText("Saldo do mês Entrou R$ 3.500,00 Gastou R$ 0,00 Sobrou R$ 3.500,00", {
    useInnerText: true,
  });
});

test("o chip de tipo troca gasto por receita, e a categoria vai junto", async ({ page }) => {
  await campo(page).fill("3500 salário");
  await expect(page.getByLabel("Prévia do gasto")).toContainText("Outros?");
  await page.getByRole("button", { name: "Tipo: gasto. Trocar para receita" }).click();

  const previa = page.getByLabel("Prévia da receita");
  await expect(previa).toContainText("Salário");
  await expect(previa).not.toContainText("Outros");
  await expect(campo(page)).toBeFocused();
  await campo(page).press("Enter");
  await expect(linha(page, "salário")).toContainText("+ R$ 3.500,00");

  // E de volta: "+50 mercado" com o chip em gasto é um gasto de mercado
  await campo(page).fill("+50 mercado");
  await page.getByRole("button", { name: "Tipo: receita. Trocar para gasto" }).click();
  await expect(page.getByLabel("Prévia do gasto")).toContainText("Mercado");
  await campo(page).press("Enter");
  await expect(page.getByText("Gasto salvo.")).toBeVisible();
  await expect(gastoNoMes(page)).toHaveText("R$ 50,00");
});

test("o saldo do mês fecha: entrou − gastou; e diz quando falta", async ({ page }) => {
  // Sem receita, no lugar do saldo, a tela ensina a lançar o que entrou
  await lancar(page, "50 ifood");
  await expect(saldo(page)).toHaveCount(0);
  await expect(page.getByText(/^Lance o que entrou no mês/)).toBeVisible();

  await lancar(page, "+1000 salário", "32,90 farmácia");
  await expect(page.getByText(/^Lance o que entrou no mês/)).toHaveCount(0);
  await expect(gastoNoMes(page)).toHaveText("R$ 82,90");
  await expect(saldo(page)).toHaveText("Saldo do mês Entrou R$ 1.000,00 Gastou R$ 82,90 Sobrou R$ 917,10", {
    useInnerText: true,
  });

  await lancar(page, "2.000 aluguel");
  await expect(saldo(page)).toHaveText("Saldo do mês Entrou R$ 1.000,00 Gastou R$ 2.082,90 Faltou R$ 1.082,90", {
    useInnerText: true,
  });
});

test("o previsto aparece à parte, embaixo do realizado", async ({ page }) => {
  await lancar(page, "+1000 salário", "50 ifood");

  // Ainda não há tela que crie previsto (é a Etapa 10, das contas fixas):
  // o teste põe uma conta e um freela previstos direto no que a demo guarda
  await page.evaluate(
    ([chave, hoje]) => {
      const estado = JSON.parse(window.localStorage.getItem(chave)!) as EstadoDemo;
      const categoria = (nome: string) => estado.categorias.find((item) => item.nome === nome)!;
      const previsto = (descricao: string, nome: string, valorCentavos: number) => ({
        id: crypto.randomUUID(),
        tipo: categoria(nome).tipo,
        valorCentavos,
        data: hoje,
        descricao,
        categoriaId: categoria(nome).id,
        contaId: null,
        pagoPor: estado.euId,
        status: "previsto" as const,
        parcela: null,
        tags: [],
        sequencia: estado.proximaSequencia++,
      });
      estado.lancamentos.push(previsto("luz", "Contas da casa", 21_800), previsto("freela", "Renda extra", 42_000));
      window.localStorage.setItem(chave, JSON.stringify(estado));
    },
    [CHAVE_DEMO, hojeEmSaoPaulo()] as const,
  );
  await page.reload();

  // O realizado não muda; o previsto vem depois, com o saldo contando ele
  await expect(gastoNoMes(page)).toHaveText("R$ 50,00");
  await expect(saldo(page)).toHaveText(
    "Saldo do mês Entrou R$ 1.000,00 Gastou R$ 50,00 Sobrou R$ 950,00 " +
      "Ainda a receber R$ 420,00 Ainda a pagar R$ 218,00 Com o previsto, sobra R$ 1.152,00",
    { useInnerText: true },
  );
});

test("editar: virar receita troca a categoria junto; Desfazer volta o gasto como era", async ({ page }) => {
  // Esqueceu o "+": o salário entrou como gasto, em "Outros"
  await lancar(page, "3500 salário");
  await expect(gastoNoMes(page)).toHaveText("R$ 3.500,00");
  await linha(page, "salário").getByRole("button").click();

  await expect(page.getByRole("dialog", { name: "Editar gasto" })).toBeVisible();
  await folha(page).getByText("Receita", { exact: true }).click();
  await expect(folha(page).getByRole("radio", { name: "Receita" })).toBeChecked();
  await expect(page.getByRole("dialog", { name: "Editar receita" })).toBeVisible();
  // A descrição diz "salário": a categoria de receita vem junto
  const salario = await folha(page).locator("option", { hasText: "Salário" }).getAttribute("value");
  await expect(folha(page).getByLabel("Categoria", { exact: true })).toHaveValue(salario!);
  await expect(folha(page).getByLabel("Quem recebeu")).toBeVisible();
  await folha(page).getByRole("button", { name: "Salvar" }).click();

  await expect(page.getByText("Alteração salva.")).toBeVisible();
  await expect(linha(page, "salário")).toContainText("+ R$ 3.500,00");
  await expect(linha(page, "salário")).toContainText("Salário");
  await expect(gastoNoMes(page)).toHaveText("R$ 0,00");

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Alteração desfeita.")).toBeVisible();
  await expect(linha(page, "salário")).not.toContainText("+");
  await expect(linha(page, "salário")).toContainText("Outros");
  await expect(gastoNoMes(page)).toHaveText("R$ 3.500,00");
});

test("um dia só de receita não mostra gasto do dia", async ({ page }) => {
  await lancar(page, "+3500 salário");
  const lista = page.getByRole("region", { name: "Gastos e receitas do mês" });
  await expect(lista.getByRole("heading", { name: "Hoje" })).toBeVisible();
  await expect(lista.getByText(/^Gasto no dia/)).toHaveCount(0);

  await lancar(page, "50 ifood");
  await expect(lista.getByText("Gasto no dia: R$ 50,00")).toBeAttached();
});
