import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NovoLancamento } from "@/lib/dados/repositorio";
import { RepositorioSupabase } from "@/lib/dados/supabase";
import { novaPessoa, supabaseLocal } from "./local";

/**
 * "O que um lança, o outro vê sem recarregar", com o Realtime de verdade: o
 * Eu lança, a Ana (mesma família) recebe o aviso; o Zé, de outra família,
 * não fica sabendo de nada. Roda no CI, com o Supabase local.
 */
const local = supabaseLocal();
const MES = "2026-11";

const pausa = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

/** Espera a condição valer — o aviso leva um instante para chegar. */
async function esperarAte(condicao: () => boolean, ms = 15_000): Promise<void> {
  const limite = Date.now() + ms;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`Passaram ${ms} ms e o aviso não chegou.`);
    await pausa(50);
  }
}

describe.runIf(local)("tempo real (Supabase local)", () => {
  const eu = novaPessoa("eu-tempo-real");
  const ana = novaPessoa("ana-tempo-real");
  const ze = novaPessoa("ze-tempo-real");
  const familias: string[] = [];
  const clientes: SupabaseClient[] = [];
  const pararDeObservar: (() => void)[] = [];
  const avisos = { ana: 0, ze: 0 };
  let doEu: RepositorioSupabase;
  let daAna: RepositorioSupabase;
  let doZe: RepositorioSupabase;
  let base: NovoLancamento;

  beforeAll(async () => {
    const familia = await local!.novaFamilia("Família Tempo Real");
    const outra = await local!.novaFamilia("Outra Família");
    familias.push(familia, outra);
    await local!.convidar(familia, eu.email, "Eu", "admin");
    await local!.convidar(familia, ana.email, "Ana");
    await local!.convidar(outra, ze.email, "Zé", "admin");
    for (const pessoa of [eu, ana, ze]) await local!.criarConta(pessoa);
    for (const pessoa of [eu, ana, ze]) clientes.push(await local!.entrar(pessoa));
    [doEu, daAna, doZe] = clientes.map((cliente) => new RepositorioSupabase(cliente));

    const mercado = (await doEu.categorias()).find((categoria) => categoria.nome === "Mercado")!;
    base = { tipo: "despesa", valorCentavos: 5_000, data: "2026-11-16", descricao: "mercado", categoriaId: mercado.id };

    pararDeObservar.push(daAna.observarLancamentos(() => avisos.ana++));
    pararDeObservar.push(doZe.observarLancamentos(() => avisos.ze++));
    // Conectar já avisa uma vez ("pode ter mudado enquanto você não ouvia")
    await esperarAte(() => avisos.ana >= 1 && avisos.ze >= 1, 30_000);

    // O Realtime pode levar uns segundos até mandar as mudanças: lança até a
    // Ana receber. (Nada de excluir aqui: exclusão chega para todo mundo.)
    for (let tentativa = 0; ; tentativa++) {
      const antes = avisos.ana;
      await doEu.criarLancamento({ ...base, descricao: "aquecimento" });
      try {
        await esperarAte(() => avisos.ana > antes, 3_000);
        break;
      } catch (erro) {
        if (tentativa >= 9) throw erro;
      }
    }
    await pausa(1_000); // deixa assentar algum aviso atrasado
  }, 90_000);

  afterAll(async () => {
    for (const parar of pararDeObservar) parar();
    for (const cliente of clientes) await cliente.removeAllChannels();
    for (const familia of familias) await local!.apagarFamilia(familia);
  });

  it("quem é de outra família não fica sabendo do que se lança nem do que se altera aqui", async () => {
    const antes = { ana: avisos.ana, ze: avisos.ze };
    const criado = await doEu.criarLancamento(base);
    await doEu.alterarLancamento(criado.id, { valorCentavos: 4_590 });
    await esperarAte(() => avisos.ana >= antes.ana + 2);
    await pausa(1_500); // tempo de sobra para um aviso indevido chegar
    expect(avisos.ze).toBe(antes.ze);
    // E se buscar de novo, nada da outra família aparece
    expect(await doZe.lancamentosDoMes(MES)).toEqual([]);
  }, 30_000);

  it("mesmo pedindo sem filtro, o Realtime não entrega lançamento de outra família (RLS)", async () => {
    const recebidos: unknown[] = [];
    const [, , clienteDoZe] = clientes;
    const canal = clienteDoZe.channel("sem-filtro", { config: { postgres_changes_options: { wait: true } } });
    await new Promise<void>((pronto, falhou) => {
      canal
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "lancamentos" }, (mudanca) => {
          recebidos.push(mudanca.new);
        })
        .subscribe((estado, erro) => {
          if (estado === "SUBSCRIBED") pronto();
          if (estado === "CHANNEL_ERROR" || estado === "TIMED_OUT") falhou(erro ?? new Error(estado));
        });
    });

    try {
      const antes = avisos.ana;
      await doEu.criarLancamento({ ...base, descricao: "segredo da família" });
      await esperarAte(() => avisos.ana > antes);
      await pausa(1_500);
      expect(recebidos).toEqual([]);
    } finally {
      await clienteDoZe.removeChannel(canal);
    }
  }, 30_000);

  it("o que eu lanço, a Ana fica sabendo — e vê ao buscar de novo", async () => {
    const antes = avisos.ana;
    const criado = await doEu.criarLancamento({ ...base, descricao: "padaria", valorCentavos: 1_850 });
    await esperarAte(() => avisos.ana > antes);
    expect(await daAna.lancamentosDoMes(MES)).toContainEqual(criado);
  }, 30_000);

  it("alterar e excluir também avisam", async () => {
    let antes = avisos.ana;
    const criado = await doEu.criarLancamento({ ...base, descricao: "farmácia" });
    await esperarAte(() => avisos.ana > antes);

    antes = avisos.ana;
    const alterado = await doEu.alterarLancamento(criado.id, { valorCentavos: 3_290 });
    await esperarAte(() => avisos.ana > antes);
    expect(await daAna.lancamentosDoMes(MES)).toContainEqual(alterado);

    antes = avisos.ana;
    await doEu.excluirLancamento(criado.id);
    await esperarAte(() => avisos.ana > antes);
    expect((await daAna.lancamentosDoMes(MES)).map((lancamento) => lancamento.id)).not.toContain(criado.id);
  }, 30_000);

  it("quem parou de observar não recebe mais aviso", async () => {
    let avisosDepois = 0;
    const parar = daAna.observarLancamentos(() => avisosDepois++);
    await esperarAte(() => avisosDepois >= 1, 30_000); // conectou
    parar();
    const antes = { geral: avisos.ana, parado: avisosDepois };

    await doEu.criarLancamento({ ...base, descricao: "depois de parar" });
    await esperarAte(() => avisos.ana > antes.geral); // o outro observador da Ana continua
    await pausa(1_000);
    expect(avisosDepois).toBe(antes.parado);
  }, 60_000);
});
