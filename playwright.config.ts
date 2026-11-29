import { defineConfig, devices } from "@playwright/test";
import { ENDERECO_DA_DEMO, visitanteQueJaEntrou } from "./e2e/visitante";

/**
 * Testes de tela, no navegador de verdade, contra o build do modo demo (sem
 * backend: cada teste começa com a demo zerada no próprio navegador, já
 * dentro do app — como quem já passou pela entrada).
 * Rode depois de `NEXT_PUBLIC_MODO=demo npm run build`. Os do modo família
 * (e2e/familia) têm a configuração deles: playwright.familia.config.ts.
 */
export default defineConfig({
  testDir: "./e2e",
  testIgnore: "familia/**",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    ...devices["Pixel 7"],
    baseURL: ENDERECO_DA_DEMO,
    storageState: visitanteQueJaEntrou(),
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx next start -p 3100",
    url: ENDERECO_DA_DEMO,
    reuseExistingServer: !process.env.CI,
  },
});
