import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { modoDoBuild, variaveisProibidasNaDemo, verificarBuild } from "../../scripts/verificar-build.mjs";

/**
 * A trava do build (scripts/verificar-build.mjs), contra builds de mentira:
 * uma pasta com um .next e os arquivos que cada teste planta.
 */

// Chaves de mentira, montadas em partes: no arquivo, nenhuma tem a cara de uma
// chave de verdade, e o secret scanning do GitHub não as confunde.
const de = (...partes: string[]) => partes.join("");
const URL_DO_PROJETO = "https://qwertyuiopasdfghjklz.supabase.co";
const CHAVE_PUBLICA = de("sb_publishable_", "x".repeat(24));
const CHAVE_SECRETA = de("sb_secret_", "x".repeat(24));
const CHAVE_DO_GOOGLE = de("AIza", "x".repeat(35));
const TOKEN_DO_TELEGRAM = de("7123456789:AA", "x".repeat(33));
const CHAVE_DE_LLM = de("sk-ant-", "x".repeat(24));

/** Uma chave JWT de mentira, como as antigas do Supabase (anon e service_role). */
function jwt(role: string) {
  const parte = (objeto: object) => Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "HS256", typ: "JWT" })}.${parte({ iss: "supabase", role, exp: 1999999999 })}.assinatura-de-mentira-123`;
}

let pastas: string[] = [];
afterEach(async () => {
  await Promise.all(pastas.map((pasta) => rm(pasta, { recursive: true, force: true })));
  pastas = [];
});

/** Um projeto com um build: { "caminho/do/arquivo": "conteúdo" }. */
async function projeto(arquivos: Record<string, string>) {
  const raiz = await mkdtemp(join(tmpdir(), "trava-do-build-"));
  pastas.push(raiz);
  const todos = { ".next/BUILD_ID": "teste", ...arquivos };
  for (const [caminho, conteudo] of Object.entries(todos)) {
    await mkdir(dirname(join(raiz, caminho)), { recursive: true });
    await writeFile(join(raiz, caminho), conteudo);
  }
  return raiz;
}

const demo = { NEXT_PUBLIC_MODO: "demo" };
const familia = {
  NEXT_PUBLIC_MODO: "familia",
  NEXT_PUBLIC_SUPABASE_URL: URL_DO_PROJETO,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: CHAVE_PUBLICA,
};

describe("trava do build: demo", () => {
  it("um build limpo passa, mesmo com o código do Supabase que a demo nunca carrega", async () => {
    const raiz = await projeto({
      ".next/static/chunks/app.js": 'console.log("demo")',
      // O cliente do Supabase vira um arquivo à parte, que a demo não baixa
      ".next/static/chunks/supabase.js": 'import("@supabase/ssr");const docs="https://supabase.com/docs";',
      // O polyfill do Object.assign testa com esta sequência, que parece um id de projeto
      ".next/static/chunks/polyfill.js": 'var n="abcdefghijklmnopqrst".split("")',
    });
    expect(await verificarBuild({ raiz, env: demo })).toEqual({ modo: "demo", problemas: [] });
  });

  it("sem a variável do modo, o build é da demo — e a trava é a da demo", async () => {
    const raiz = await projeto({ ".next/static/chunks/app.js": `fetch("${URL_DO_PROJETO}/rest/v1")` });
    const { modo, problemas } = await verificarBuild({ raiz, env: {} });
    expect(modo).toBe("demo");
    expect(problemas).toHaveLength(1);
  });

  it("variável do Supabase, do Telegram ou de LLM no ambiente da demo derruba o build", async () => {
    const raiz = await projeto({ ".next/static/chunks/app.js": "" });
    const env = {
      ...demo,
      NEXT_PUBLIC_SUPABASE_URL: URL_DO_PROJETO,
      SUPABASE_SECRET_KEY: CHAVE_SECRETA,
      TELEGRAM_BOT_TOKEN: "123",
      GEMINI_API_KEY: "abc",
    };
    const origem = (nome: string) => (nome === "SUPABASE_SECRET_KEY" ? "no .env.local" : undefined);
    const { problemas } = await verificarBuild({ raiz, env, origem });
    expect(problemas).toEqual([
      "variável GEMINI_API_KEY",
      "variável NEXT_PUBLIC_SUPABASE_URL",
      "variável SUPABASE_SECRET_KEY (no .env.local)",
      "variável TELEGRAM_BOT_TOKEN",
    ]);
    // O valor nunca aparece: o log do CI é público
    expect(problemas.join(" ")).not.toContain(CHAVE_SECRETA);
  });

  it("variável vazia, ou que não é segredo, não conta", () => {
    expect(
      variaveisProibidasNaDemo({
        NEXT_PUBLIC_MODO: "demo",
        NEXT_PUBLIC_SUPABASE_URL: "  ",
        ANTHROPIC_BASE_URL: "https://exemplo.com",
        NODE_ENV: "production",
        VERCEL_URL: "demo.vercel.app",
      }),
    ).toEqual([]);
  });

  it.each([
    ["URL de projeto Supabase", `const url="${URL_DO_PROJETO}"`],
    ["chave publishable do Supabase", `headers:{apikey:"${CHAVE_PUBLICA}"}`],
    ["chave secreta do Supabase", `"${CHAVE_SECRETA}"`],
    ["chave JWT do Supabase (anon ou service_role)", `"${jwt("anon")}"`],
    ["chave de API do Google (Gemini)", `"${CHAVE_DO_GOOGLE}"`],
    ["token de bot do Telegram", `"${TOKEN_DO_TELEGRAM}"`],
    ["chave da OpenAI ou da Anthropic", `"${CHAVE_DE_LLM}"`],
  ])("acha %s em qualquer arquivo do build", async (nome, conteudo) => {
    const raiz = await projeto({ ".next/server/chunks/rota.js": conteudo });
    const { problemas } = await verificarBuild({ raiz, env: demo });
    expect(problemas).toEqual([`${nome} em .next/server/chunks/rota.js`]);
  });

  it("procura também na pasta public, mas não no cache do build", async () => {
    const raiz = await projeto({
      "public/config.json": `{"url":"${URL_DO_PROJETO}"}`,
      ".next/cache/antigo.js": `"${CHAVE_SECRETA}"`,
    });
    const { problemas } = await verificarBuild({ raiz, env: demo });
    expect(problemas).toEqual(["URL de projeto Supabase em public/config.json"]);
  });

  it("lista no máximo três arquivos por achado", async () => {
    const arquivos = Object.fromEntries(
      [1, 2, 3, 4, 5].map((n) => [`.next/static/chunks/${n}.js`, `"${CHAVE_PUBLICA}"`]),
    );
    const { problemas } = await verificarBuild({ raiz: await projeto(arquivos), env: demo });
    expect(problemas).toHaveLength(1);
    expect(problemas[0]).toMatch(/^chave publishable do Supabase em (.+, ){2}.+ e mais 2$/);
  });
});

describe("trava do build: família", () => {
  it("a URL e a chave publishable vão para o navegador de propósito", async () => {
    const raiz = await projeto({
      ".next/static/chunks/app.js": `createBrowserClient("${URL_DO_PROJETO}","${CHAVE_PUBLICA}")`,
      ".next/static/chunks/antiga.js": `"${jwt("anon")}"`,
    });
    expect(await verificarBuild({ raiz, env: familia })).toEqual({ modo: "familia", problemas: [] });
  });

  it("chave secreta no que vai para o navegador derruba o build", async () => {
    const raiz = await projeto({
      ".next/static/chunks/a.js": `"${CHAVE_SECRETA}"`,
      ".next/static/chunks/b.js": `"${jwt("service_role")}"`,
    });
    const { problemas } = await verificarBuild({ raiz, env: familia });
    expect(problemas).toEqual([
      "chave secreta do Supabase em .next/static/chunks/a.js",
      "chave service_role do Supabase em .next/static/chunks/b.js",
    ]);
  });

  it("no servidor, a família pode usar o que for dela", async () => {
    const raiz = await projeto({
      ".next/static/chunks/app.js": "",
      ".next/server/chunks/seed.js": `"${CHAVE_SECRETA}"`,
    });
    expect((await verificarBuild({ raiz, env: familia })).problemas).toEqual([]);
  });
});

describe("trava do build: o resto", () => {
  it("sem o .next, avisa que falta o build", async () => {
    const raiz = await projeto({});
    await rm(join(raiz, ".next"), { recursive: true });
    const { problemas } = await verificarBuild({ raiz, env: demo });
    expect(problemas).toEqual(["não achei o build (.next): rode o next build antes"]);
  });

  it("lê o modo como o app: sem acento, maiúscula ou espaço sobrando; inválido é erro", () => {
    expect(modoDoBuild(undefined)).toBe("demo");
    expect(modoDoBuild(" ")).toBe("demo");
    expect(modoDoBuild(" Família ")).toBe("familia");
    expect(() => modoDoBuild("producao")).toThrow(/inválido/);
  });
});
