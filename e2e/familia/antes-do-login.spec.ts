import { expect, test } from "@playwright/test";

/**
 * O modo família antes do login, no build de produção. O Supabase do build é
 * de mentira: nenhum teste aqui chega a chamá-lo.
 */

test("sem login, qualquer página leva para o login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/entrar$/);
  await expect(page.getByRole("button", { name: "Entrar com o Google" })).toBeVisible();
});

test("o manifest abre sem login — senão não daria para instalar o app", async ({ request }) => {
  // O navegador busca o manifest sem os cookies da sessão
  const resposta = await request.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(resposta.status()).toBe(200);
  expect(await resposta.json()).toMatchObject({ name: "Gerenciador de Despesas", short_name: "Despesas" });
});

test("a tela de login já é instalável, e a CSP não bloqueia nada nela", async ({ page }) => {
  const bloqueios: string[] = [];
  page.on("console", (mensagem) => {
    if (/Content Security Policy/i.test(mensagem.text())) bloqueios.push(mensagem.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (evento) => {
      console.error(`Content Security Policy: ${evento.violatedDirective} bloqueou ${evento.blockedURI}`);
    });
  });

  await page.goto("/entrar");
  await expect(page.getByRole("button", { name: "Entrar com o Google" })).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors).toEqual([]);
  expect(bloqueios).toEqual([]);
});

test("a CSP libera só o Supabase do projeto, e a família não aparece em busca", async ({ page, request }) => {
  const cabecalhos = (await request.get("/entrar")).headers();
  const supabase = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://exemplo.supabase.co").host;
  expect(cabecalhos["content-security-policy"]).toContain(`connect-src 'self' https://${supabase} wss://${supabase};`);
  expect(cabecalhos["x-robots-tag"]).toBe("noindex, nofollow");

  await page.goto("/entrar");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
});
