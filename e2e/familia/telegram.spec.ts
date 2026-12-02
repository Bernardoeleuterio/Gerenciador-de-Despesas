import { expect, test } from "@playwright/test";
import { HEADER_DO_SEGREDO } from "../../src/lib/telegram/webhook";
import { SEGREDO_DO_WEBHOOK_DE_TESTE } from "./telegram-de-mentira";

/**
 * O webhook do bot do Telegram, no build do modo família: quem chama é o
 * Telegram, sem sessão — então o login não pode barrar, e quem barra é o
 * segredo no header.
 */

test("o webhook não passa pelo login, e sem o segredo certo é recusado", async ({ request }) => {
  const tentativas: Record<string, string>[] = [{}, { [HEADER_DO_SEGREDO]: "outro-segredo" }];
  for (const headers of tentativas) {
    const resposta = await request.post("/api/telegram", { data: { update_id: 1 }, headers, maxRedirects: 0 });
    expect(resposta.status()).toBe(401);
  }
});

test("com o segredo certo, o webhook aceita (uma atualização vazia não chama nada)", async ({ request }) => {
  const resposta = await request.post("/api/telegram", {
    data: { update_id: 1 },
    headers: { [HEADER_DO_SEGREDO]: SEGREDO_DO_WEBHOOK_DE_TESTE },
    maxRedirects: 0,
  });
  expect(resposta.status()).toBe(200);
});

test("a tela do Telegram, sem login, leva para o login", async ({ page }) => {
  await page.goto("/telegram");
  await expect(page).toHaveURL(/\/entrar$/);
});
