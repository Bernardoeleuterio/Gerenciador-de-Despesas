import { dataCalendarioValida, lerValorComSinalCentavos, type TransacaoBruta } from "./csv";

export interface ResultadoOfx {
  transacoes: TransacaoBruta[];
  ignoradas: number;
  /** Nome da instituição (<ORG>) quando presente no cabeçalho do OFX. */
  nomeBanco: string | null;
}

/** Detecta se um arquivo é OFX pela extensão ou pelas tags OFX/STMTTRN. */
export function ehArquivoOfx(conteudo: string, nomeArquivo = ""): boolean {
  if (/\.(ofx|qfx)$/i.test(nomeArquivo.trim())) return true;
  return /<OFX[\s>]|<STMTTRN[\s>]/i.test(conteudo);
}

/** `20261201120000[-3:BRT]` ou `20261201` → `"2026-12-01"`. */
export function lerDataOfx(texto: string): string | null {
  const achado = /^(\d{4})(\d{2})(\d{2})/.exec(texto.trim());
  if (!achado) return null;
  return dataCalendarioValida(Number(achado[1]), Number(achado[2]), Number(achado[3]));
}

function decodificarXml(texto: string): string {
  return texto
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

/** Extrai o valor de uma tag OFX (tanto SGML `<TAG>valor\n` quanto XML `<TAG>valor</TAG>`). */
function lerTagOfx(bloco: string, tag: string): string | null {
  const xml = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i").exec(bloco);
  if (xml) return decodificarXml(xml[1].trim());
  const sgml = new RegExp(`<${tag}>([^<\\r\\n]+)`, "i").exec(bloco);
  if (sgml) return decodificarXml(sgml[1].trim());
  return null;
}

/**
 * Lê um arquivo OFX 1.x (SGML dos bancos brasileiros) ou 2.x (XML), extraindo
 * cada `<STMTTRN>`. No padrão OFX, `TRNAMT < 0` é gasto e `TRNAMT > 0` é receita.
 */
export function parsearOfx(conteudo: string): ResultadoOfx {
  const semBom = conteudo.replace(/^\uFEFF/, "");
  const nomeBanco = lerTagOfx(semBom, "ORG");

  // Separa os blocos <STMTTRN>: funciona tanto com </STMTTRN> quanto em SGML sem fechamento
  const blocos = semBom.split(/<STMTTRN\s*>/i).slice(1);
  const transacoes: TransacaoBruta[] = [];
  let ignoradas = 0;

  for (let i = 0; i < blocos.length; i++) {
    const bruto = blocos[i];
    const fim = bruto.search(/<\/STMTTRN\s*>|<\/BANKTRANLIST\s*>/i);
    const bloco = fim >= 0 ? bruto.slice(0, fim) : bruto;

    const dtPosted = lerTagOfx(bloco, "DTPOSTED");
    const trnAmt = lerTagOfx(bloco, "TRNAMT");
    const memo = lerTagOfx(bloco, "MEMO");
    const name = lerTagOfx(bloco, "NAME");
    const descricao = (memo || name || "").replace(/\s+/g, " ").trim();

    const data = dtPosted ? lerDataOfx(dtPosted) : null;
    const valorComSinal = trnAmt ? lerValorComSinalCentavos(trnAmt) : null;

    if (!data || !descricao || valorComSinal === null) {
      ignoradas++;
      continue;
    }

    transacoes.push({
      linha: i + 1,
      data,
      descricao: descricao.slice(0, 120),
      valorCentavos: Math.abs(valorComSinal),
      tipo: valorComSinal < 0 ? "despesa" : "receita",
    });
  }

  return { transacoes, ignoradas, nomeBanco };
}
