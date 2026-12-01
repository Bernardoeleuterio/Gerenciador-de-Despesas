import { expect, test, type Page } from "@playwright/test";

/** O app instalável no celular e os headers de segurança, no build de produção (modo demo). */

async function abrir(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** Largura e altura de um PNG, lidas do cabeçalho do arquivo. */
function tamanhoDoPng(png: Buffer): string {
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
}

test("o Chrome considera o app instalável na tela inicial", async ({ page }) => {
  await abrir(page);
  const cdp = await page.context().newCDPSession(page);

  const { url, errors, data } = await cdp.send("Page.getAppManifest");
  expect(new URL(url).pathname).toBe("/manifest.webmanifest");
  expect(errors).toEqual([]);
  expect(JSON.parse(data ?? "{}")).toMatchObject({ short_name: "Despesas", display: "standalone", start_url: "/" });

  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors).toEqual([]);
});

test("os ícones do manifest existem e têm o tamanho que ele diz; o do iPhone também", async ({ page, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.icons.map((icone: { purpose: string }) => icone.purpose).sort()).toEqual([
    "any",
    "any",
    "maskable",
    "maskable",
  ]);
  for (const icone of manifest.icons as { src: string; sizes: string }[]) {
    const resposta = await request.get(icone.src);
    expect(resposta.headers()["content-type"]).toBe("image/png");
    expect(tamanhoDoPng(await resposta.body()), icone.src).toBe(icone.sizes);
  }

  await abrir(page);
  const iphone = page.locator('link[rel="apple-touch-icon"]');
  const href = await iphone.getAttribute("href");
  expect(tamanhoDoPng(await (await request.get(href!)).body())).toBe("180x180");
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "Despesas");
});

test("toda resposta sai com os headers de segurança; a demo só conversa com ela mesma", async ({ request }) => {
  for (const caminho of ["/", "/membros", "/manifest.webmanifest", "/icones/192.png"]) {
    const cabecalhos = (await request.get(caminho)).headers();
    const politica = cabecalhos["content-security-policy"];
    expect(politica, caminho).toContain("frame-ancestors 'none'");
    expect(politica, caminho).toContain("connect-src 'self';");
    expect(politica, caminho).toContain("object-src 'none'");
    expect(cabecalhos["referrer-policy"], caminho).toBe("same-origin");
    expect(cabecalhos["x-content-type-options"], caminho).toBe("nosniff");
    expect(cabecalhos["x-frame-options"], caminho).toBe("DENY");
  }
});

test("no uso normal, a CSP não bloqueia nada", async ({ page }) => {
  const bloqueios: string[] = [];
  page.on("console", (mensagem) => {
    if (/Content Security Policy/i.test(mensagem.text())) bloqueios.push(mensagem.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (evento) => {
      console.error(`Content Security Policy: ${evento.violatedDirective} bloqueou ${evento.blockedURI}`);
    });
  });

  await abrir(page);
  await page.getByLabel("Novo gasto").fill("50 ifood");
  await page.getByLabel("Novo gasto").press("Enter");
  await expect(page.getByText("Gasto salvo.")).toBeVisible();
  // O resumo (barras com style), a folha de edição e outro mês
  await page.getByRole("region", { name: "Gastos e receitas do mês" }).getByRole("button").first().click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Mês anterior" }).click();
  await page.getByRole("link", { name: "Membros" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  expect(bloqueios).toEqual([]);
});
