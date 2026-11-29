import type { Modo } from "./modo";

/**
 * Os headers de segurança de toda resposta. Ficam aqui, como função pura, e o
 * next.config.ts só aplica: assim dá para testar o que sai em cada modo.
 */

export interface OpcoesDeSeguranca {
  modo: Modo;
  /** A URL do Supabase (só no modo família): a única origem de fora que o navegador chama. */
  supabaseUrl?: string;
  /** `next dev`: o React usa eval para mostrar os erros do servidor no navegador. */
  desenvolvimento?: boolean;
}

export interface Cabecalho {
  key: string;
  value: string;
}

/** API e tempo real (WebSocket) do Supabase, na mesma origem. */
function origensDoSupabase(url: string | undefined): string[] {
  if (!url) return [];
  const { protocol, host } = new URL(url);
  return [`${protocol}//${host}`, `${protocol === "https:" ? "wss:" : "ws:"}//${host}`];
}

/**
 * A Content Security Policy. Sem nonce: as páginas saem prontas do build
 * (cacheComponents), e nonce obrigaria a montar cada página a cada visita.
 * Por isso o script inline do próprio Next passa com 'unsafe-inline' — mas
 * nenhum script de fora entra, e o navegador só conversa com o próprio app
 * (e, na família, com o Supabase).
 */
export function politicaDeConteudo({ modo, supabaseUrl, desenvolvimento }: OpcoesDeSeguranca): string {
  const diretivas: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(desenvolvimento ? ["'unsafe-eval'"] : [])],
    // As barras do resumo têm a largura no atributo style
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...(modo === "familia" ? origensDoSupabase(supabaseUrl) : [])],
    "manifest-src": ["'self'"],
    "worker-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    // Ninguém põe o app dentro de um iframe (clickjacking)
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(diretivas)
    .map(([nome, valores]) => `${nome} ${valores.join(" ")}`)
    .join("; ");
}

export function cabecalhosDeSeguranca(opcoes: OpcoesDeSeguranca): Cabecalho[] {
  return [
    { key: "Content-Security-Policy", value: politicaDeConteudo(opcoes) },
    // O endereço do app não sai para outros sites nem pelo Referer
    { key: "Referrer-Policy", value: "same-origin" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    // O frame-ancestors já cobre; este é para navegador antigo
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
    { key: "Strict-Transport-Security", value: "max-age=63072000" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    // A versão da família não aparece em busca nenhuma
    ...(opcoes.modo === "familia" ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : []),
  ];
}
