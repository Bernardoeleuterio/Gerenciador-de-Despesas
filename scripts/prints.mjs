// Tira os prints do README a partir da demo, com o relógio parado num dia
// fixo: com a mesma semente e o mesmo dia, a família de exemplo é sempre a
// mesma — e os prints também. Nunca da versão da família.
//
//   NEXT_PUBLIC_MODO=demo npm run build
//   npm run prints            → docs/prints/*.png

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "@playwright/test";

const PORTA = 3200;
const ENDERECO = `http://127.0.0.1:${PORTA}`;
// Como quem já passou pela entrada da demo (src/lib/visitante.ts)
const VISITANTE = {
  cookies: [],
  origins: [{ origin: ENDERECO, localStorage: [{ name: "gerenciador-de-despesas:visitante", value: "sim" }] }],
};
// Um dia com contas fixas ainda a pagar, depois do salário
const HOJE = new Date("2026-12-11T12:00:00-03:00");
const PASTA = fileURLToPath(new URL("../docs/prints/", import.meta.url));
const NEXT = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));

async function esperarOServidor() {
  for (let tentativa = 0; tentativa < 60; tentativa++) {
    try {
      if ((await fetch(ENDERECO)).ok) return;
    } catch {
      // ainda subindo
    }
    await new Promise((pronto) => setTimeout(pronto, 500));
  }
  throw new Error(`O servidor não subiu em ${ENDERECO}. Rodou o build da demo antes?`);
}

const servidor = spawn(process.execPath, [NEXT, "start", "-p", String(PORTA)], { stdio: "ignore" });
try {
  await esperarOServidor();
  await mkdir(PASTA, { recursive: true });
  // O campo de data segue a língua do sistema, não a da página: dd/mm/aaaa
  const navegador = await chromium.launch({
    args: ["--lang=pt-BR"],
    env: { ...process.env, LANG: "pt_BR.UTF-8", LANGUAGE: "pt_BR:pt" },
  });

  /** Um celular com a demo aberta no dia fixo, já com os dados na tela. */
  async function abrir(colorScheme) {
    const contexto = await navegador.newContext({
      ...devices["Pixel 7"],
      colorScheme,
      deviceScaleFactor: 2,
      locale: "pt-BR",
      timezoneId: "America/Sao_Paulo",
      storageState: VISITANTE,
    });
    const pagina = await contexto.newPage();
    await pagina.clock.setFixedTime(HOJE);
    await pagina.goto(ENDERECO);
    await pagina.getByRole("heading", { level: 1, name: "Dezembro de 2026" }).waitFor();
    // Sem o cursor piscando no campo: o print sai igual toda vez
    await pagina.getByLabel("Novo gasto").blur();
    return { contexto, pagina };
  }

  // O mês em números, com o saldo e as contas a pagar
  const claro = await abrir("light");
  await claro.pagina.screenshot({ path: `${PASTA}mes.png` });
  await claro.contexto.close();

  // O lançamento rápido: enquanto se digita, a prévia em chips
  const lancamento = await abrir("light");
  await lancamento.pagina.getByLabel("Novo gasto").fill("600 geladeira 10x cartão");
  await lancamento.pagina.getByText("10x de R$ 60,00").waitFor();
  await lancamento.pagina.screenshot({ path: `${PASTA}lancamento.png` });
  await lancamento.contexto.close();

  // Os relatórios: o gasto contra o mês anterior e a evolução dos meses
  const relatorios = await abrir("light");
  await relatorios.pagina.getByRole("link", { name: "Relatórios", exact: true }).click();
  const doMes = relatorios.pagina.getByRole("heading", { level: 2, name: "Dezembro de 2026" });
  await doMes.waitFor();
  await doMes.evaluate((elemento) => elemento.scrollIntoView({ block: "start" }));
  await relatorios.pagina.screenshot({ path: `${PASTA}relatorios.png` });
  await relatorios.contexto.close();

  // O orçamento: a renda com destino e o começo dos limites das categorias
  const orcamento = await abrir("light");
  await orcamento.pagina.getByRole("link", { name: "Orçamento", exact: true }).click();
  const titulo = orcamento.pagina.getByRole("heading", { level: 2, name: "Dezembro de 2026" });
  await titulo.waitFor();
  // O título do mês logo abaixo da faixa da demo (o scroll-padding da página desconta a faixa)
  await titulo.evaluate((elemento) => elemento.scrollIntoView({ block: "start" }));
  await orcamento.pagina.screenshot({ path: `${PASTA}orcamento.png` });
  await orcamento.contexto.close();

  // A busca pela tag da viagem, no tema escuro: categorias diferentes, numa busca só
  const escuro = await abrir("dark");
  await escuro.pagina.getByRole("link", { name: "Busca", exact: true }).click();
  await escuro.pagina.getByRole("button", { name: /^#viagem-praia/ }).click();
  await escuro.pagina.getByRole("status").waitFor();
  await escuro.pagina.getByLabel("Buscar").blur();
  await escuro.pagina.screenshot({ path: `${PASTA}busca-escuro.png` });
  await escuro.contexto.close();

  // A fatura do cartão no mês, com as compras do período
  const cartoes = await abrir("light");
  await cartoes.pagina.getByRole("link", { name: "Cartões" }).click();
  await cartoes.pagina.getByRole("heading", { level: 2, name: "Faturas de dezembro de 2026" }).waitFor();
  await cartoes.pagina.screenshot({ path: `${PASTA}cartoes.png` });
  await cartoes.contexto.close();

  await navegador.close();
  console.log(`Prints em ${PASTA}`);
} finally {
  servidor.kill();
}
