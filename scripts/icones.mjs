// Os ícones do app saem todos de um desenho só: um recibo branco com três
// barras (as do "por categoria") sobre o verde. Este script gera os tamanhos
// que o navegador e os celulares pedem. Só precisa rodar de novo se o desenho
// mudar:  npm run icones

import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const VERDE = "#047857";
const PAPEL = "#ffffff";

/**
 * O desenho, numa grade de 512. `cantos`: fundo arredondado (favicon e ícone
 * comum) ou quadrado até a borda (maskable e iPhone, que recortam sozinhos).
 * O recibo fica dentro do círculo central de 80%, a área segura do maskable.
 */
function desenho({ cantos }) {
  // Borda de baixo do recibo em zigue-zague: 12 segmentos de 20, da direita para a esquerda
  const dentes = Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? "l-20 20" : "l-20 -20")).join(" ");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">`,
    `<rect width="512" height="512" rx="${cantos ? 112 : 0}" fill="${VERDE}"/>`,
    `<path d="M136 120a16 16 0 0 1 16-16h208a16 16 0 0 1 16 16V388 ${dentes}Z" fill="${PAPEL}"/>`,
    `<rect x="172" y="164" width="168" height="28" rx="14" fill="${VERDE}"/>`,
    `<rect x="172" y="224" width="112" height="28" rx="14" fill="${VERDE}"/>`,
    `<rect x="172" y="284" width="140" height="28" rx="14" fill="${VERDE}"/>`,
    `</svg>`,
  ].join("");
}

/** Um .ico com PNGs dentro (o formato aceita, e todo navegador atual lê). */
function ico(imagens) {
  const cabecalho = Buffer.alloc(6);
  cabecalho.writeUInt16LE(0, 0);
  cabecalho.writeUInt16LE(1, 2); // tipo: ícone
  cabecalho.writeUInt16LE(imagens.length, 4);
  let posicao = 6 + 16 * imagens.length;
  const entradas = imagens.map(({ tamanho, png }) => {
    const entrada = Buffer.alloc(16);
    entrada.writeUInt8(tamanho, 0);
    entrada.writeUInt8(tamanho, 1);
    entrada.writeUInt16LE(1, 4); // planos de cor
    entrada.writeUInt16LE(32, 6); // bits por pixel
    entrada.writeUInt32LE(png.length, 8);
    entrada.writeUInt32LE(posicao, 12);
    posicao += png.length;
    return entrada;
  });
  return Buffer.concat([cabecalho, ...entradas, ...imagens.map(({ png }) => png)]);
}

const raiz = (caminho) => fileURLToPath(new URL(`../${caminho}`, import.meta.url));
const navegador = await chromium.launch();
const pagina = await navegador.newPage();

async function png(tamanho, cantos) {
  await pagina.setViewportSize({ width: tamanho, height: tamanho });
  await pagina.setContent(
    `<html><body style="margin:0">${desenho({ cantos }).replace("<svg ", `<svg width="${tamanho}" height="${tamanho}" `)}</body></html>`,
  );
  return pagina.screenshot({ omitBackground: true });
}

await mkdir(raiz("public/icones"), { recursive: true });
await writeFile(raiz("src/app/icon.svg"), `${desenho({ cantos: true })}\n`);
await writeFile(raiz("src/app/apple-icon.png"), await png(180, false));
await writeFile(
  raiz("src/app/favicon.ico"),
  ico([
    { tamanho: 16, png: await png(16, true) },
    { tamanho: 32, png: await png(32, true) },
    { tamanho: 48, png: await png(48, true) },
  ]),
);
for (const tamanho of [192, 512]) {
  await writeFile(raiz(`public/icones/${tamanho}.png`), await png(tamanho, true));
  await writeFile(raiz(`public/icones/maskable-${tamanho}.png`), await png(tamanho, false));
}

await navegador.close();
console.log("Ícones em src/app e public/icones.");
