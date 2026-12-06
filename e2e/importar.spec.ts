import { expect, test } from "@playwright/test";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/**
 * Importar extrato e fatura (Etapa 19): upload de CSV e OFX no navegador,
 * mapeamento salvo por banco, prévia com regras de categoria e detecção de
 * duplicados (mesmo valor, até 2 dias e descrição parecida).
 */
const HOJE = new Date("2026-12-02T12:00:00-03:00");

test.beforeEach(async ({ page, context }) => {
  await comecarComAFamiliaVazia(context);
  await page.clock.setFixedTime(HOJE);
});

test("aceite da Etapa 19: importar fatura CSV sem duplicar o gasto lançado à mão e salvar mapeamento do banco", async ({
  page,
  baseURL,
}) => {
  const paraFora: string[] = [];
  page.on("request", (requisicao) => {
    const url = new URL(requisicao.url());
    if (url.protocol.startsWith("http") && url.origin !== new URL(baseURL!).origin) paraFora.push(url.href);
  });

  // 1. Lança 50 ifood à mão na tela inicial
  await page.goto("/");
  await page.getByLabel("Novo gasto").fill("50 ifood");
  await page.getByLabel("Novo gasto").press("Enter");
  await expect(page.getByText("Gasto salvo.")).toBeVisible();

  // 2. Abre Importar pelo menu e sobe uma fatura CSV estilo Nubank contendo o mesmo iFood (+1 dia) e 2 compras novas
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Importar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Importar" })).toBeVisible();

  const faturaCsv = [
    "date,title,amount",
    "2026-12-03,IFOOD *IFOOD BR,50.00",
    "2026-12-02,UBER *TRIP,24.90",
    "2026-12-01,DROGASIL FARMACIA 142,45.50",
  ].join("\n");

  await page.getByLabel("Arquivo CSV ou OFX").setInputFiles({
    name: "fatura-nubank.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(faturaCsv, "utf8"),
  });

  // 3. Salva o mapeamento de colunas para "Nubank fatura"
  await page.getByLabel("Nome do banco para salvar o mapeamento").fill("Nubank fatura");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByText('Mapeamento de "Nubank fatura" salvo neste navegador.')).toBeVisible();

  // 4. Confere a prévia: iFood marcado como duplicado e desmarcado por padrão; 2 novos marcados
  const previa = page.getByRole("region", { name: "Prévia da importação" });
  await expect(previa).toContainText("3 encontrados · 2 para importar · 1 possível duplicado");
  await expect(previa).toContainText("Possível duplicado — já existe ifood");
  await expect(previa.getByLabel("Importar IFOOD *IFOOD BR")).not.toBeChecked();
  await expect(previa.getByLabel("Importar UBER *TRIP")).toBeChecked();
  await expect(previa.getByLabel("Importar DROGASIL FARMACIA 142")).toBeChecked();
  await expect(previa).toContainText("R$ 70,40");

  // 5. Confirma importação e confere no mês que o total é 50 + 24,90 + 45,50 = 120,40 (iFood não duplicou!)
  await previa.getByRole("button", { name: "Importar 2 lançamentos" }).click();
  await expect(page.getByText("2 lançamentos importados.")).toBeVisible();

  await page.getByRole("link", { name: "Ver no mês →" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("R$ 120,40").first()).toBeVisible();
  const lista = page.getByRole("region", { name: "Gastos e receitas do mês" });
  await expect(lista).toContainText("UBER *TRIP");
  await expect(lista).toContainText("DROGASIL FARMACIA 142");
  await expect(lista.getByText(/ifood/i)).toHaveCount(1);

  // 6. Ao voltar em Importar e subir outro CSV, o mapeamento salvo continua disponível
  await page.goto("/importar");
  await page.getByLabel("Arquivo CSV ou OFX").setInputFiles({
    name: "outro.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(faturaCsv, "utf8"),
  });
  await expect(page.getByRole("button", { name: "Nubank fatura", exact: true })).toBeVisible();
  expect(paraFora).toEqual([]);
});

test("importa extrato OFX com gasto e receita e carrega fatura de exemplo na demo", async ({ page }) => {
  await page.goto("/importar");

  const ofx = [
    "OFXHEADER:100",
    "<OFX>",
    "<SIGNONMSGSRSV1><SONRS><FI><ORG>Banco Inter</FI></SONRS></SIGNONMSGSRSV1>",
    "<BANKTRANLIST>",
    "<STMTTRN>",
    "<TRNTYPE>DEBIT",
    "<DTPOSTED>20261201120000[-3:BRT]",
    "<TRNAMT>-89.90",
    "<MEMO>CONTA DE LUZ ENEL",
    "<STMTTRN>",
    "<TRNTYPE>CREDIT",
    "<DTPOSTED>20261202",
    "<TRNAMT>3500.00",
    "<NAME>SALARIO EMPRESA",
    "</BANKTRANLIST>",
    "</OFX>",
  ].join("\n");

  await page.getByLabel("Arquivo CSV ou OFX").setInputFiles({
    name: "extrato-inter.ofx",
    mimeType: "application/x-ofx",
    buffer: Buffer.from(ofx, "utf8"),
  });

  await expect(page.getByText(/Banco Inter/)).toBeVisible();
  const previa = page.getByRole("region", { name: "Prévia da importação" });
  await expect(previa).toContainText("2 encontrados · 2 para importar");
  await expect(previa).toContainText("R$ 89,90");
  await expect(previa).toContainText("+R$ 3.500,00");

  await previa.getByRole("button", { name: "Importar 2 lançamentos" }).click();
  await expect(page.getByText("2 lançamentos importados.")).toBeVisible();

  // Botão da demo gera fatura de exemplo detectando duplicado contra o que acabou de entrar
  await page.getByRole("button", { name: "Testar com fatura de exemplo" }).click();
  await expect(page.getByRole("region", { name: "Prévia da importação" })).toContainText("1 possível duplicado");
});
