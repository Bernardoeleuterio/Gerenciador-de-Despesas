import { expect, test } from "@playwright/test";
import { comecarComAFamiliaVazia } from "./familia-vazia";

/**
 * A tela "Telegram" na demo (Etapas 17 e 17b): o simulador roda o mesmo bot no
 * navegador — sem bot de verdade, sem servidor e sem chave —, o código sai igual
 * ao da família e o webhook não existe.
 */
const DIA_2_AS_10H = new Date("2026-12-02T10:00:00-03:00");

test.beforeEach(async ({ page, context }) => {
  await comecarComAFamiliaVazia(context);
  await page.clock.setFixedTime(DIA_2_AS_10H);
});

test("pelo menu, abre o simulador e gera o código: seis dígitos, comando e validade", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Telegram" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Telegram" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Bot da família (simulado)" })).toBeVisible();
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

test("bot simulado (aceite da Etapa 17b): 50 ifood → ✅ Confirmar → aparece no mês sem sair do navegador", async ({
  page,
  baseURL,
}) => {
  const paraFora: string[] = [];
  page.on("request", (requisicao) => {
    const url = new URL(requisicao.url());
    if (url.protocol.startsWith("http") && url.origin !== new URL(baseURL!).origin) paraFora.push(url.href);
  });

  await page.goto("/telegram");
  const conversa = page.getByRole("log", { name: "Conversa com o bot" });
  await expect(conversa).toContainText("Mande o gasto como no app");

  await page.getByLabel("Mensagem para o bot").fill("50 ifood");
  await page.getByRole("button", { name: "Enviar" }).click();

  await expect(conversa).toContainText("Lançar?");
  await expect(conversa).toContainText("R$ 50,00 · Delivery e restaurantes");
  await page.getByRole("button", { name: "✅ Confirmar" }).click();

  await expect(conversa).toContainText("✅ Lançado");
  await expect(page.getByRole("button", { name: "✅ Confirmar" })).toHaveCount(0);

  const lancados = page.getByRole("region", { name: "Lançados pelo bot" });
  await expect(lancados).toContainText("ifood");
  await expect(lancados).toContainText("R$ 50,00");

  await lancados.getByRole("link", { name: "Ver no mês →" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Dezembro de 2026" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Gastos e receitas do mês" })).toContainText("ifood");
  await expect(page.getByRole("region", { name: "Gastos e receitas do mês" })).toContainText("R$ 50,00");
  expect(paraFora).toEqual([]);
});

test("bot simulado: ✏️ Corrigir descarta a prévia sem lançar nada", async ({ page }) => {
  await page.goto("/telegram");
  await page.getByLabel("Mensagem para o bot").fill("50 ifod");
  await page.getByRole("button", { name: "Enviar" }).click();

  const conversa = page.getByRole("log", { name: "Conversa com o bot" });
  await expect(conversa).toContainText("Lançar?");
  await page.getByRole("button", { name: "✏️ Corrigir" }).click();

  await expect(conversa).toContainText("✏️ Descartado");
  await expect(page.getByRole("button", { name: "✅ Confirmar" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Lançados pelo bot" })).toHaveCount(0);

  await page.getByRole("link", { name: "← Início" }).click();
  await expect(page.getByText(/Nenhum gasto ainda neste mês\./)).toBeVisible();
});

test("bot simulado: no grupo, conversa comum é ignorada e chip de exemplo lança compra parcelada", async ({ page }) => {
  await page.goto("/telegram");
  const conversa = page.getByRole("log", { name: "Conversa com o bot" });

  // No privado, chip de compra parcelada
  await page.getByRole("button", { name: "600 geladeira 10x cartão" }).click();
  await expect(conversa).toContainText("10x de R$ 60,00");
  await page.getByRole("button", { name: "✅ Confirmar" }).click();
  await expect(conversa).toContainText("✅ Lançado, em 10 parcelas");
  await expect(page.getByRole("region", { name: "Lançados pelo bot" })).toContainText("10x");

  // No grupo, conversa comum não recebe resposta do bot
  await page.getByText("Grupo da família", { exact: true }).click();
  await expect(conversa).toContainText("Grupo da família simulado");
  await page.getByRole("button", { name: "chego em 10 minutos" }).click();
  await expect(conversa).toContainText("chego em 10 minutos");
  await expect(conversa).not.toContainText("Lançar?");

  await page.getByRole("button", { name: "50 ifood" }).click();
  await expect(conversa).toContainText("Lançar?");
  await expect(conversa).toContainText("R$ 50,00 · Delivery e restaurantes");
});

test("bot simulado: texto livre e áudio gravados na demo lançam só após ✅, sem chamada externa", async ({
  page,
  baseURL,
}) => {
  const paraFora: string[] = [];
  page.on("request", (requisicao) => {
    const url = new URL(requisicao.url());
    if (url.protocol.startsWith("http") && url.origin !== new URL(baseURL!).origin) paraFora.push(url.href);
  });

  await page.goto("/telegram");
  const conversa = page.getByRole("log", { name: "Conversa com o bot" });

  // Texto livre com resposta gravada (fallback do parser)
  await page.getByRole("button", { name: "paguei 89 e 90 de luz ontem no pix" }).click();
  await expect(conversa).toContainText("R$ 89,90 · Contas da casa");
  await expect(conversa).toContainText("ontem");
  await page.getByRole("button", { name: "✅ Confirmar" }).click();
  await expect(conversa).toContainText("✅ Lançado");

  // Áudio simulado: mostra transcrição 🎤 e exige confirmação ✅
  await page.getByRole("button", { name: "🎤 Áudio: farmácia" }).click();
  await expect(conversa).toContainText('🎤 "comprei remédio na farmácia por trinta e dois e noventa"');
  await expect(conversa).toContainText("R$ 32,90 · Saúde");
  await page.getByRole("button", { name: "✅ Confirmar" }).click();

  const lancados = page.getByRole("region", { name: "Lançados pelo bot" });
  await expect(lancados).toContainText("farmácia");
  await expect(lancados).toContainText("luz");
  expect(paraFora).toEqual([]);
});

test("na demo, o webhook do Telegram não existe", async ({ request }) => {
  const resposta = await request.post("/api/telegram", { data: { update_id: 1 }, maxRedirects: 0 });
  expect(resposta.status()).toBe(404);
});
