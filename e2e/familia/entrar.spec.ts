import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * O login com e-mail e senha, no build do modo família. O Supabase do build é
 * de mentira: as respostas do Auth são simuladas aqui, do jeito que o Supabase
 * responde (os códigos de erro de verdade são conferidos no Supabase local do CI).
 */

const TOKEN = "**/auth/v1/token?grant_type=password";

async function entrar(page: Page, email = "mae@exemplo.com", senha = "uma-senha-qualquer") {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

function responder(status: number, corpo: object) {
  return (rota: Route) => rota.fulfill({ status, contentType: "application/json", body: JSON.stringify(corpo) });
}

test("senha errada: a tela avisa sem dizer se o e-mail tem conta", async ({ page }) => {
  await page.route(
    TOKEN,
    responder(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }),
  );
  await entrar(page);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("E-mail ou senha não conferem.");
  await expect(page).toHaveURL(/\/entrar$/);
  // Dá para tentar de novo
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeEnabled();
});

test("tentativas demais, ou sem internet: a tela diz o que fazer", async ({ page }) => {
  await page.route(TOKEN, responder(429, { code: 429, error_code: "over_request_rate_limit", msg: "Too many" }));
  await entrar(page);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Muitas tentativas seguidas. Espere um pouco e tente de novo.");

  await page.unrouteAll();
  await page.route(TOKEN, (rota) => rota.abort("internetdisconnected"));
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Não deu para entrar agora. Confira a internet e tente de novo.");
});

test("o e-mail vai sem espaço nem maiúscula, e a senha fica escondida até pedir para mostrar", async ({ page }) => {
  let enviado: { email?: string; password?: string } = {};
  await page.route(TOKEN, (rota) => {
    enviado = rota.request().postDataJSON();
    return responder(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" })(rota);
  });
  await page.goto("/entrar");
  const senha = page.getByLabel("Senha", { exact: true });
  await expect(senha).toHaveAttribute("type", "password");
  await page.getByLabel("Mostrar a senha").check();
  await expect(senha).toHaveAttribute("type", "text");

  await entrar(page, "  Mae@Exemplo.com ", "Senha Com Espaço");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  expect(enviado).toMatchObject({ email: "mae@exemplo.com", password: "Senha Com Espaço" });
});

test("com a sessão do Supabase, ela vai para os cookies e a tela segue para o início", async ({ page, context }) => {
  const base64url = (objeto: object) => Buffer.from(JSON.stringify(objeto)).toString("base64url");
  const agora = Math.floor(Date.now() / 1000);
  const usuario = {
    id: "8b4c8f2e-6a43-4a9e-9d3e-0b6f1c2d3e4f",
    aud: "authenticated",
    role: "authenticated",
    email: "mae@exemplo.com",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    created_at: new Date().toISOString(),
  };
  const accessToken = [
    base64url({ alg: "HS256", typ: "JWT" }),
    base64url({ sub: usuario.id, role: "authenticated", aud: "authenticated", exp: agora + 3600 }),
    "assinatura-de-mentira",
  ].join(".");
  await page.route(
    TOKEN,
    responder(200, {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: agora + 3600,
      refresh_token: "refresh-de-mentira",
      user: usuario,
    }),
  );

  const paraOInicio = page.waitForRequest((pedido) => pedido.isNavigationRequest() && new URL(pedido.url()).pathname === "/");
  await entrar(page);
  await paraOInicio;
  const nomes = (await context.cookies()).map((cookie) => cookie.name);
  expect(nomes.some((nome) => nome.startsWith("sb-") && nome.includes("auth-token"))).toBe(true);
});
