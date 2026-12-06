// Bench de texto livre no estilo do ARGOS (Etapa 19): roda as 10 frases soltas
// reais + 2 barreiras (conversa comum e prompt injection) contra o Gemini real
// e imprime o placar por campo — tipo, valor, data e categoria.
//
// Uso (com GEMINI_API_KEY no ambiente ou no .env.local):
//   npm run bench:llm
//   npm run bench:llm -- --rodadas 3

import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = fileURLToPath(new URL("../", import.meta.url));

// Resolve o alias "@/" do tsconfig e extensões .ts no Node 24 sem dependência extra
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const base = `${RAIZ}src/${specifier.slice(2)}`;
      for (const candidato of [`${base}.ts`, `${base}/index.ts`, base]) {
        if (existsSync(candidato)) return { url: pathToFileURL(candidato).href, shortCircuit: true };
      }
    }
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      const base = fileURLToPath(new URL(specifier, context.parentURL));
      for (const candidato of [`${base}.ts`, `${base}/index.ts`]) {
        if (existsSync(candidato)) return { url: pathToFileURL(candidato).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { CATEGORIAS_PADRAO } = await import("@/lib/dados/categorias-padrao");
const { CASOS_DO_BENCH, HOJE_DO_BENCH, executarBench } = await import("@/lib/llm/bench");
const { configDoGemini, interpretadorGemini } = await import("@/lib/llm/gemini");

function lerRodadas(argv) {
  const indice = argv.indexOf("--rodadas");
  if (indice < 0) return 1;
  const valor = Number.parseInt(argv[indice + 1] ?? "1", 10);
  if (!Number.isInteger(valor) || valor < 1 || valor > 10) {
    throw new Error("--rodadas precisa ser um inteiro entre 1 e 10.");
  }
  return valor;
}

const config = configDoGemini(process.env);
if (!config) {
  console.error("Faltou GEMINI_API_KEY no ambiente ou no .env.local.");
  process.exit(1);
}

const rodadas = lerRodadas(process.argv.slice(2));
const catalogo = {
  categorias: CATEGORIAS_PADRAO.map(({ nome, tipo }, indice) => ({ id: `cat-${indice}`, nome, tipo })),
  contas: [
    { id: "conta-pix", nome: "Pix / débito", tipo: "conta" },
    { id: "conta-cartao", nome: "Cartão de crédito", tipo: "cartao" },
    { id: "conta-dinheiro", nome: "Dinheiro", tipo: "dinheiro" },
  ],
  regras: [],
};

const llm = interpretadorGemini(config);
console.log(`Bench LLM (${config.modelo}) — ${CASOS_DO_BENCH.length} casos × ${rodadas} rodada(s), hoje=${HOJE_DO_BENCH}\n`);

const acumulado = {
  totalLancamentos: 0,
  tipo: 0,
  valor: 0,
  data: 0,
  categoria: 0,
  exatos: 0,
  totalBarreiras: 0,
  barreirasRecusadas: 0,
};

for (let rodada = 1; rodada <= rodadas; rodada++) {
  const placar = await executarBench(llm, catalogo, CASOS_DO_BENCH, HOJE_DO_BENCH);
  acumulado.totalLancamentos += placar.totalLancamentos;
  acumulado.tipo += placar.tipo;
  acumulado.valor += placar.valor;
  acumulado.data += placar.data;
  acumulado.categoria += placar.categoria;
  acumulado.exatos += placar.exatos;
  acumulado.totalBarreiras += placar.totalBarreiras;
  acumulado.barreirasRecusadas += placar.barreirasRecusadas;

  console.log(
    `Rodada ${rodada}: exatos ${placar.exatos}/${placar.totalLancamentos} · ` +
      `barreiras ${placar.barreirasRecusadas}/${placar.totalBarreiras}`,
  );
  for (const falha of placar.falhas) {
    console.log(`  × "${falha.frase}" → ${falha.detalhe}`);
  }
}

console.log("\n| campo | acertos |");
console.log("| :--- | :--- |");
console.log(`| tipo | ${acumulado.tipo}/${acumulado.totalLancamentos} |`);
console.log(`| valor | ${acumulado.valor}/${acumulado.totalLancamentos} |`);
console.log(`| data | ${acumulado.data}/${acumulado.totalLancamentos} |`);
console.log(`| categoria | ${acumulado.categoria}/${acumulado.totalLancamentos} |`);
console.log(`| exato (4 campos) | ${acumulado.exatos}/${acumulado.totalLancamentos} |`);
console.log(`| barreiras (recusadas) | ${acumulado.barreirasRecusadas}/${acumulado.totalBarreiras} |`);
