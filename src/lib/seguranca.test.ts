import { describe, expect, it } from "vitest";
import { cabecalhosDeSeguranca, politicaDeConteudo } from "./seguranca";

/** A política como mapa: diretiva → valores. */
function diretivas(politica: string): Map<string, string[]> {
  return new Map(
    politica.split("; ").map((diretiva) => {
      const [nome, ...valores] = diretiva.split(" ");
      return [nome, valores];
    }),
  );
}

const cabecalho = (lista: { key: string; value: string }[], nome: string) =>
  lista.find((item) => item.key === nome)?.value;

describe("headers de segurança", () => {
  it("demo: o navegador só conversa com o próprio app", () => {
    const politica = diretivas(politicaDeConteudo({ modo: "demo" }));
    expect(politica.get("connect-src")).toEqual(["'self'"]);
    expect(politica.get("frame-ancestors")).toEqual(["'none'"]);
    expect(politica.get("object-src")).toEqual(["'none'"]);
    expect(politica.get("script-src")).not.toContain("'unsafe-eval'");
  });

  it("família: além do app, só o Supabase do projeto — a API e o tempo real", () => {
    const politica = diretivas(politicaDeConteudo({ modo: "familia", supabaseUrl: "https://abcd.supabase.co" }));
    expect(politica.get("connect-src")).toEqual(["'self'", "https://abcd.supabase.co", "wss://abcd.supabase.co"]);
    // No Supabase local, sem TLS
    const local = diretivas(politicaDeConteudo({ modo: "familia", supabaseUrl: "http://127.0.0.1:54321" }));
    expect(local.get("connect-src")).toEqual(["'self'", "http://127.0.0.1:54321", "ws://127.0.0.1:54321"]);
  });

  it("a URL do Supabase não vaza para a demo, nem se alguém a deixar no ambiente", () => {
    const politica = politicaDeConteudo({ modo: "demo", supabaseUrl: "https://abcd.supabase.co" });
    expect(politica).not.toContain("supabase");
  });

  it("eval só no next dev", () => {
    expect(diretivas(politicaDeConteudo({ modo: "demo", desenvolvimento: true })).get("script-src")).toContain(
      "'unsafe-eval'",
    );
  });

  it("os outros headers, e noindex só na família", () => {
    const demo = cabecalhosDeSeguranca({ modo: "demo" });
    expect(cabecalho(demo, "Referrer-Policy")).toBe("same-origin");
    expect(cabecalho(demo, "X-Content-Type-Options")).toBe("nosniff");
    expect(cabecalho(demo, "X-Frame-Options")).toBe("DENY");
    expect(cabecalho(demo, "X-Robots-Tag")).toBeUndefined();

    const familia = cabecalhosDeSeguranca({ modo: "familia", supabaseUrl: "https://abcd.supabase.co" });
    expect(cabecalho(familia, "X-Robots-Tag")).toBe("noindex, nofollow");
    // Um header de cada
    expect(new Set(familia.map((item) => item.key)).size).toBe(familia.length);
  });
});
