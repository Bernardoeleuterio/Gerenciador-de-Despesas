// A trava do build. Roda logo depois do `next build` — é o `npm run build` —
// na máquina, no CI e na Vercel. Se achar algo, o build falha, e nada vai
// para o ar.
//
// - Demo: nenhuma variável do Supabase, do Telegram ou de LLM no ambiente do
//   build, e nenhuma URL de projeto Supabase nem chave em nada que o build
//   gerou. Com a URL no ambiente, o build da demo a colava nos arquivos que
//   vão para o navegador — mesmo sem nunca chamá-la.
// - Família: nenhuma chave secreta no que vai para o navegador.
//
// O log nunca mostra o valor achado, só onde: o log do CI é público.

import { readdir, readFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

/** Variáveis que o projeto da demo não pode ter. */
const VARIAVEL_PROIBIDA_NA_DEMO =
  /SUPABASE|^POSTGRES_|^DATABASE_URL$|^TELEGRAM_|^(?:GEMINI|GOOGLE|OPENAI|ANTHROPIC|LLM)_\w*(?:KEY|TOKEN|SECRET)$/;

const URL_DE_PROJETO = {
  nome: "URL de projeto Supabase",
  padrao: /\b[a-z0-9]{20}\.supabase\.(?:co|in)\b/g,
};
const CHAVE_PUBLICA = { nome: "chave publishable do Supabase", padrao: /\bsb_publishable_[\w-]{8,}/g };
const CHAVE_SECRETA = { nome: "chave secreta do Supabase", padrao: /\bsb_secret_[\w-]{8,}/g };
const JWT = /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g;
const CHAVE_JWT = { nome: "chave JWT do Supabase (anon ou service_role)", padrao: JWT };
const CHAVE_SERVICE_ROLE = {
  nome: "chave service_role do Supabase",
  padrao: JWT,
  confere: (jwt) => papelDoJwt(jwt) === "service_role",
};
const OUTRAS_CHAVES = [
  { nome: "chave de API do Google (Gemini)", padrao: /\bAIza[\w-]{35}/g },
  { nome: "token de bot do Telegram", padrao: /\b\d{8,10}:AA[\w-]{30,}/g },
  { nome: "chave da OpenAI ou da Anthropic", padrao: /\bsk-(?:ant-|proj-)?[\w-]{20,}/g },
];

/** O que procurar, e onde, em cada modo. */
const REGRAS = {
  // A demo inteira é pública (e o servidor dela não precisa de nada disso):
  // procura em tudo o que o build gerou.
  demo: {
    pastas: [".next", "public"],
    regras: [URL_DE_PROJETO, CHAVE_PUBLICA, CHAVE_SECRETA, CHAVE_JWT, ...OUTRAS_CHAVES],
  },
  // A família leva a URL e a chave publishable para o navegador, de propósito
  // (quem protege é o RLS). Segredo, não: procura no que o navegador baixa.
  familia: {
    pastas: [".next/static", "public"],
    regras: [CHAVE_SECRETA, CHAVE_SERVICE_ROLE, ...OUTRAS_CHAVES],
  },
};

/** O papel ("role") de uma chave JWT, ou undefined se não der para ler. */
function papelDoJwt(jwt) {
  try {
    const carga = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
    return carga.role;
  } catch {
    return undefined;
  }
}

/** O modo do build, como o app lê (src/lib/modo.ts): sem a variável, demo. */
export function modoDoBuild(valor) {
  if (valor === undefined || valor.trim() === "") return "demo";
  const normalizado = valor.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (normalizado === "demo" || normalizado === "familia") return normalizado;
  throw new Error(`NEXT_PUBLIC_MODO inválido: "${valor}".`);
}

/** As variáveis com valor que a demo não pode ter, em ordem alfabética. */
export function variaveisProibidasNaDemo(env) {
  return Object.keys(env)
    .filter((nome) => VARIAVEL_PROIBIDA_NA_DEMO.test(nome) && (env[nome] ?? "").trim() !== "")
    .sort();
}

/** Todos os arquivos de uma pasta, menos o cache do build. */
async function arquivos(pasta) {
  let itens;
  try {
    itens = await readdir(pasta, { withFileTypes: true });
  } catch (erro) {
    if (erro.code === "ENOENT") return [];
    throw erro;
  }
  const lista = [];
  for (const item of itens) {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) {
      if (caminho.endsWith(join(".next", "cache"))) continue;
      lista.push(...(await arquivos(caminho)));
    } else if (item.isFile()) {
      lista.push(caminho);
    }
  }
  return lista;
}

/** Os nomes das regras que um texto quebra. */
function regrasQuebradas(texto, regras) {
  return regras
    .filter((regra) => {
      for (const [achado] of texto.matchAll(regra.padrao)) {
        if (!regra.confere || regra.confere(achado)) return true;
      }
      return false;
    })
    .map((regra) => regra.nome);
}

/**
 * Confere o build em `raiz` (a pasta do projeto) com o ambiente `env`.
 * Devolve o modo e a lista de problemas — vazia, se está tudo certo.
 * `origem(nome)` diz de onde veio uma variável, para a mensagem.
 *
 * @param {{
 *   raiz: string,
 *   env: Record<string, string | undefined>,
 *   origem?: (nome: string) => string | undefined,
 * }} opcoes
 * @returns {Promise<{ modo: "demo" | "familia", problemas: string[] }>}
 */
export async function verificarBuild({ raiz, env, origem = () => undefined }) {
  const modo = modoDoBuild(env.NEXT_PUBLIC_MODO);
  const problemas = [];

  if (modo === "demo") {
    for (const nome of variaveisProibidasNaDemo(env)) {
      const de = origem(nome);
      problemas.push(`variável ${nome}${de ? ` (${de})` : ""}`);
    }
  }

  const { pastas, regras } = REGRAS[modo];
  const achados = new Map(); // regra → arquivos
  let algumArquivo = false;
  for (const pasta of pastas) {
    for (const arquivo of await arquivos(join(raiz, pasta))) {
      algumArquivo ||= pasta.startsWith(".next");
      const texto = (await readFile(arquivo)).toString("latin1");
      for (const nome of regrasQuebradas(texto, regras)) {
        const caminho = relative(raiz, arquivo).replaceAll("\\", "/");
        achados.set(nome, [...(achados.get(nome) ?? []), caminho]);
      }
    }
  }
  if (!algumArquivo) problemas.push("não achei o build (.next): rode o next build antes");

  for (const [nome, lista] of achados) {
    const mostrar = lista.slice(0, 3).join(", ");
    const resto = lista.length > 3 ? ` e mais ${lista.length - 3}` : "";
    problemas.push(`${nome} em ${mostrar}${resto}`);
  }
  return { modo, problemas };
}

async function principal() {
  const raiz = process.cwd();
  // O mesmo ambiente que o next build viu: o da máquina mais os arquivos .env
  const doProcesso = { ...process.env };
  const { default: nextEnv } = await import("@next/env");
  const { combinedEnv, loadedEnvFiles } = nextEnv.loadEnvConfig(raiz, false, {
    info: () => {},
    error: console.error,
  });
  const origem = (nome) => {
    if (doProcesso[nome] !== undefined) return "no ambiente do build";
    const arquivo = loadedEnvFiles.find((carregado) => nome in carregado.env);
    return arquivo ? `no ${basename(arquivo.path)}` : undefined;
  };

  const { modo, problemas } = await verificarBuild({ raiz, env: combinedEnv, origem });
  if (problemas.length === 0) {
    console.log(
      modo === "demo"
        ? "Trava do build (demo): nenhuma variável nem URL do Supabase, nenhuma chave."
        : "Trava do build (família): nenhuma chave secreta no que vai para o navegador.",
    );
    return;
  }

  console.error(`\nTrava do build (${modo === "demo" ? "demo" : "família"}): o build não pode ir para o ar.`);
  for (const problema of problemas) console.error(`  - ${problema}`);
  console.error(
    modo === "demo"
      ? "\nA demo não leva nada do Supabase, do Telegram nem de LLM. Na Vercel, tire a variável do projeto\n" +
          "da demo (só NEXT_PUBLIC_MODO=demo fica). Na sua máquina, rode o build da demo sem o .env.local\n" +
          "da família. Se nenhuma variável foi citada, procure a URL ou a chave no código.\n"
      : "\nChave secreta nunca vai para o navegador: confira se nenhuma variável secreta ganhou o\n" +
          "prefixo NEXT_PUBLIC_ e se nenhum componente do navegador a lê.\n",
  );
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await principal();
}
