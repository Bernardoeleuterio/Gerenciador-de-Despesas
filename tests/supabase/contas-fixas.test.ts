import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RepositorioSupabase } from "@/lib/dados/supabase";
import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido/datas";
import { mesDe } from "@/lib/meses";
import { novaPessoa, supabaseLocal } from "./local";

/**
 * O aceite da Etapa 10 que só o banco de verdade testa: duas pessoas abrindo
 * o app no mesmo instante, no primeiro dia do mês. As duas chamam a geração
 * dos previstos ao mesmo tempo, em duas conexões — e cada conta fixa tem que
 * aparecer uma vez só. Roda no CI, com o Supabase local.
 */
const local = supabaseLocal();

describe.runIf(local)("contas fixas no Supabase local", () => {
  const eu = novaPessoa("eu-contas-fixas");
  const ana = novaPessoa("ana-contas-fixas");
  let familia: string;
  let doEu: RepositorioSupabase;
  let daAna: RepositorioSupabase;

  beforeAll(async () => {
    familia = await local!.novaFamilia("Família das Contas Fixas");
    await local!.convidar(familia, eu.email, "Eu", "admin");
    await local!.convidar(familia, ana.email, "Ana");
    await local!.criarConta(eu);
    await local!.criarConta(ana);
    doEu = new RepositorioSupabase(await local!.entrar(eu));
    daAna = new RepositorioSupabase(await local!.entrar(ana));
  }, 30_000);

  afterAll(async () => {
    if (familia) await local!.apagarFamilia(familia);
  });

  it("duas pessoas gerando ao mesmo tempo não geram em dobro", async () => {
    const categorias = await doEu.categorias();
    const categoria = (nome: string) => categorias.find((item) => item.nome === nome)!.id;
    const contas = [
      { descricao: "aluguel", dia: 10, categoria: "Moradia" },
      { descricao: "luz", dia: 15, categoria: "Contas da casa" },
      { descricao: "internet", dia: 12, categoria: "Contas da casa" },
      { descricao: "netflix", dia: 7, categoria: "Assinaturas" },
      { descricao: "academia", dia: 5, categoria: "Saúde" },
    ];
    for (const conta of contas) {
      await doEu.criarRecorrencia({
        tipo: "despesa",
        descricao: conta.descricao,
        valorCentavos: 10_000,
        dia: conta.dia,
        categoriaId: categoria(conta.categoria),
      });
    }

    // Várias vezes ao mesmo tempo, das duas contas: como dois celulares abrindo
    const criados = await Promise.all([
      doEu.gerarPrevistos(),
      daAna.gerarPrevistos(),
      doEu.gerarPrevistos(),
      daAna.gerarPrevistos(),
    ]);
    expect(criados.reduce((soma, quantos) => soma + quantos, 0)).toBe(contas.length);

    const previstos = (await daAna.lancamentosDoMes(mesDe(hojeEmSaoPaulo()))).filter((l) => l.status === "previsto");
    expect(previstos.map((l) => l.descricao).sort()).toEqual(contas.map((c) => c.descricao).sort());
  });

  it("quem é de outra família não gera nada desta", async () => {
    const intruso = novaPessoa("intruso-contas-fixas");
    const outraFamilia = await local!.novaFamilia("Outra Família");
    try {
      await local!.convidar(outraFamilia, intruso.email, "Intruso", "admin");
      await local!.criarConta(intruso);
      const deFora = new RepositorioSupabase(await local!.entrar(intruso));
      // Uma conta fixa nova, ainda sem previsto, nesta família
      const nova = await doEu.criarRecorrencia({
        tipo: "despesa",
        descricao: "spotify",
        valorCentavos: 2_190,
        dia: 14,
        categoriaId: (await doEu.categorias()).find((item) => item.nome === "Assinaturas")!.id,
      });
      expect(await deFora.gerarPrevistos()).toBe(0);
      expect(await deFora.recorrencias()).toEqual([]);
      // Quem é da família, sim
      expect(await daAna.gerarPrevistos()).toBe(1);
      expect((await doEu.recorrencias()).map((r) => r.id)).toContain(nova.id);
    } finally {
      await local!.apagarFamilia(outraFamilia);
    }
  });
});
