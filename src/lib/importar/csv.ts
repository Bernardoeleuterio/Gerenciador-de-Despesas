import type { TipoLancamento } from "@/lib/dados/repositorio";
import { normalizarTermo } from "@/lib/dados/validacao";
import { diasNoMes } from "@/lib/meses";

/**
 * Convenção do sinal do valor no arquivo:
 * - "extrato": negativo é gasto, positivo é receita (padrão de conta corrente e OFX).
 * - "fatura": positivo é gasto, negativo é estorno/receita (padrão de CSV de fatura de cartão, ex.: Nubank).
 */
export type ConvencaoDeSinal = "extrato" | "fatura";

export interface MapeamentoCsv {
  /** Índices 0-based no cabeçalho do CSV. */
  data: number;
  descricao: number;
  valor: number;
  sinal: ConvencaoDeSinal;
}

export interface TabelaCsv {
  separador: ";" | "," | "\t";
  cabecalhos: string[];
  linhas: string[][];
}

/** Uma linha já lida de um arquivo CSV ou OFX, antes de categorizar e checar duplicados. */
export interface TransacaoBruta {
  /** Posição original no arquivo (1-based) para identificar na prévia. */
  linha: number;
  /** `AAAA-MM-DD`, sem fuso. */
  data: string;
  descricao: string;
  /** Centavos inteiros, sempre positivos. */
  valorCentavos: number;
  tipo: TipoLancamento;
}

const TETO_CENTAVOS = 1_000_000_000;

/** Confere se AAAA-MM-DD é uma data válida do calendário (recusa 2026-02-30). */
export function dataCalendarioValida(ano: number, mes: number, dia: number): string | null {
  if (ano < 1900 || ano > 2999 || mes < 1 || mes > 12 || dia < 1) return null;
  const mesStr = `${String(ano).padStart(4, "0")}-${String(mes).padStart(2, "0")}`;
  if (dia > diasNoMes(mesStr)) return null;
  return `${mesStr}-${String(dia).padStart(2, "0")}`;
}

/**
 * Lê datas comuns em extratos/faturas:
 * - `2026-12-01` (ou `2026-12-01T12:00:00` / `2026-12-01 12:00`)
 * - `01/12/2026` ou `01-12-2026`
 * - `01/12/26` (assume 2000+)
 */
export function lerDataDoArquivo(texto: string): string | null {
  const limpo = texto.trim();
  if (!limpo) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(limpo);
  if (iso) return dataCalendarioValida(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const br = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})(?:$|\s)/.exec(limpo);
  if (br) {
    const anoBruto = Number(br[3]);
    const ano = br[3].length === 2 ? 2000 + anoBruto : anoBruto;
    return dataCalendarioValida(ano, Number(br[2]), Number(br[1]));
  }

  return null;
}

/**
 * Converte um valor de extrato/fatura para centavos inteiros COM sinal:
 * aceita padrão BR (`-1.250,90`, `R$ 89,90`), padrão americano (`-89.90`, `1,250.90`),
 * notação contábil `(89,90)` e sufixo `D`/`C` (débito/crédito).
 * Retorna null se inválido, zero ou acima do teto.
 */
export function lerValorComSinalCentavos(texto: string): number | null {
  let limpo = texto.trim().replace(/\u00a0/g, " ");
  if (!limpo) return null;

  let negativo = false;
  if (/^\(.*\)$/.test(limpo)) {
    negativo = true;
    limpo = limpo.slice(1, -1).trim();
  }
  if (/\s*[Dd]$/.test(limpo)) {
    negativo = true;
    limpo = limpo.replace(/\s*[Dd]$/, "").trim();
  } else if (/\s*[Cc]$/.test(limpo)) {
    limpo = limpo.replace(/\s*[Cc]$/, "").trim();
  }

  limpo = limpo.replace(/^r\$\s*/i, "").trim();
  if (limpo.startsWith("-")) {
    negativo = true;
    limpo = limpo.slice(1).trim();
  } else if (limpo.startsWith("+")) {
    limpo = limpo.slice(1).trim();
  } else if (limpo.endsWith("-")) {
    negativo = true;
    limpo = limpo.slice(0, -1).trim();
  }
  limpo = limpo.replace(/^r\$\s*/i, "").replace(/\s+/g, "");

  if (!/^\d[\d.,]*$/.test(limpo)) return null;

  const temVirgula = limpo.includes(",");
  const temPonto = limpo.includes(".");
  let reaisStr: string;
  let centavosStr = "00";

  if (temVirgula && temPonto) {
    const ultimaVirgula = limpo.lastIndexOf(",");
    const ultimoPonto = limpo.lastIndexOf(".");
    if (ultimaVirgula > ultimoPonto) {
      // Padrão BR: 1.250,90
      reaisStr = limpo.slice(0, ultimaVirgula).replace(/\./g, "");
      centavosStr = limpo.slice(ultimaVirgula + 1);
    } else {
      // Padrão US: 1,250.90
      reaisStr = limpo.slice(0, ultimoPonto).replace(/,/g, "");
      centavosStr = limpo.slice(ultimoPonto + 1);
    }
  } else if (temVirgula) {
    const partes = limpo.split(",");
    if (partes.length === 2 && partes[1].length <= 2) {
      reaisStr = partes[0];
      centavosStr = partes[1];
    } else if (partes.every((p, i) => (i === 0 ? p.length >= 1 && p.length <= 3 : p.length === 3))) {
      reaisStr = partes.join("");
    } else {
      return null;
    }
  } else if (temPonto) {
    const partes = limpo.split(".");
    if (partes.length === 2 && partes[1].length <= 2) {
      reaisStr = partes[0];
      centavosStr = partes[1];
    } else if (partes.every((p, i) => (i === 0 ? p.length >= 1 && p.length <= 3 : p.length === 3))) {
      reaisStr = partes.join("");
    } else {
      return null;
    }
  } else {
    reaisStr = limpo;
  }

  if (!/^\d+$/.test(reaisStr) || !/^\d{1,2}$/.test(centavosStr)) return null;
  const centavos = Number(reaisStr) * 100 + Number(centavosStr.padEnd(2, "0"));
  if (!Number.isSafeInteger(centavos) || centavos <= 0 || centavos > TETO_CENTAVOS) return null;
  return negativo ? -centavos : centavos;
}

/** Detecta o separador mais provável olhando a primeira linha fora de aspas. */
function detectarSeparador(texto: string): ";" | "," | "\t" {
  const primeiraLinha = texto.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  let emAspas = false;
  const contagens: Record<";" | "," | "\t", number> = { ";": 0, ",": 0, "\t": 0 };
  for (let i = 0; i < primeiraLinha.length; i++) {
    const ch = primeiraLinha[i];
    if (ch === '"') emAspas = !emAspas;
    else if (!emAspas && (ch === ";" || ch === "," || ch === "\t")) contagens[ch]++;
  }
  if (contagens[";"] >= contagens[","] && contagens[";"] >= contagens["\t"] && contagens[";"] > 0) return ";";
  if (contagens["\t"] > contagens[","] && contagens["\t"] > 0) return "\t";
  return ",";
}

/** Faz o parsing RFC-4180 (aspas dobradas, quebras de linha dentro de aspas, BOM). */
export function parsearCsv(conteudo: string): TabelaCsv {
  const semBom = conteudo.replace(/^\uFEFF/, "");
  const separador = detectarSeparador(semBom);
  const linhas: string[][] = [];
  let linhaAtual: string[] = [];
  let campo = "";
  let emAspas = false;

  for (let i = 0; i < semBom.length; i++) {
    const ch = semBom[i];
    if (emAspas) {
      if (ch === '"') {
        if (semBom[i + 1] === '"') {
          campo += '"';
          i++;
        } else {
          emAspas = false;
        }
      } else {
        campo += ch;
      }
      continue;
    }

    if (ch === '"' && campo === "") {
      emAspas = true;
    } else if (ch === separador) {
      linhaAtual.push(campo.trim());
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && semBom[i + 1] === "\n") i++;
      linhaAtual.push(campo.trim());
      if (linhaAtual.some((celula) => celula !== "")) linhas.push(linhaAtual);
      linhaAtual = [];
      campo = "";
    } else {
      campo += ch;
    }
  }
  linhaAtual.push(campo.trim());
  if (linhaAtual.some((celula) => celula !== "")) linhas.push(linhaAtual);

  if (linhas.length === 0) return { separador, cabecalhos: [], linhas: [] };
  const [cabecalhos, ...dados] = linhas;
  return { separador, cabecalhos, linhas: dados };
}

function acharColuna(cabecalhos: readonly string[], candidatos: readonly string[]): number {
  const normalizados = cabecalhos.map(normalizarTermo);
  for (const alvo of candidatos) {
    const exato = normalizados.indexOf(alvo);
    if (exato >= 0) return exato;
  }
  for (const alvo of candidatos) {
    const parcial = normalizados.findIndex((col) => col.includes(alvo));
    if (parcial >= 0) return parcial;
  }
  return -1;
}

/** Sugere automaticamente o mapeamento de colunas pelos cabeçalhos típicos dos bancos BR. */
export function sugerirMapeamentoCsv(cabecalhos: readonly string[]): MapeamentoCsv {
  const total = cabecalhos.length;
  const data = acharColuna(cabecalhos, ["data", "date", "dt", "data lancamento", "data da compra", "lancamento"]);
  const descricao = acharColuna(cabecalhos, [
    "descricao",
    "title",
    "historico",
    "estabelecimento",
    "memo",
    "description",
    "nome",
    "detalhe",
  ]);
  const valor = acharColuna(cabecalhos, ["valor", "amount", "quantia", "value", "total"]);

  const norm = cabecalhos.map(normalizarTermo);
  // Fatura do Nubank usa exatamente "date,title,amount" (positivo = gasto)
  const pareceFatura =
    (norm.includes("date") && norm.includes("title") && norm.includes("amount")) ||
    norm.some((col) => col.includes("fatura") || col.includes("cartao"));

  const clamp = (indice: number, padrao: number) =>
    indice >= 0 && indice < total ? indice : Math.min(padrao, Math.max(0, total - 1));

  return {
    data: clamp(data, 0),
    descricao: clamp(descricao, 1),
    valor: clamp(valor, 2),
    sinal: pareceFatura ? "fatura" : "extrato",
  };
}

/**
 * Converte as linhas de um CSV já parseado em `TransacaoBruta[]` usando o
 * mapeamento escolhido. Linhas inválidas (resumo de fatura, saldo anterior,
 * valor zero) são contadas em `ignoradas`.
 */
export function extrairTransacoesCsv(
  tabela: TabelaCsv,
  mapeamento: MapeamentoCsv,
): { transacoes: TransacaoBruta[]; ignoradas: number } {
  const transacoes: TransacaoBruta[] = [];
  let ignoradas = 0;

  for (let i = 0; i < tabela.linhas.length; i++) {
    const linha = tabela.linhas[i];
    const dataBruta = linha[mapeamento.data] ?? "";
    const descricaoBruta = (linha[mapeamento.descricao] ?? "").replace(/^'(?=[=+\-@])/, "").trim();
    const valorBruto = linha[mapeamento.valor] ?? "";

    const data = lerDataDoArquivo(dataBruta);
    const valorComSinal = lerValorComSinalCentavos(valorBruto);
    if (!data || !descricaoBruta || valorComSinal === null) {
      ignoradas++;
      continue;
    }

    const tipo: TipoLancamento =
      mapeamento.sinal === "fatura"
        ? valorComSinal > 0
          ? "despesa"
          : "receita"
        : valorComSinal < 0
          ? "despesa"
          : "receita";

    transacoes.push({
      linha: i + 2, // linha 1 é o cabeçalho
      data,
      descricao: descricaoBruta.slice(0, 120),
      valorCentavos: Math.abs(valorComSinal),
      tipo,
    });
  }

  return { transacoes, ignoradas };
}
