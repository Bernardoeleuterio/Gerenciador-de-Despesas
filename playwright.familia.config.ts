import { defineConfig, devices } from "@playwright/test";

/**
 * Testes de tela do modo família, sem login: o que qualquer um vê antes de
 * entrar (redirecionamento, manifest, headers). Rode depois de um build em
 * modo família — o Supabase pode ser um endereço de mentira, porque nada aqui
 * chega a chamá-lo:
 *
 *   NEXT_PUBLIC_MODO=familia NEXT_PUBLIC_SUPABASE_URL=https://exemplo.supabase.co \
 *   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_exemplo npm run build
 *   npm run test:tela:familia
 */
export default defineConfig({
  testDir: "./e2e/familia",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    ...devices["Pixel 7"],
    baseURL: "http://127.0.0.1:3101",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx next start -p 3101",
    url: "http://127.0.0.1:3101/entrar",
    reuseExistingServer: !process.env.CI,
  },
});
