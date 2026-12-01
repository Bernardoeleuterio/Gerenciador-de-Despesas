import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Lancamento } from "@/lib/dados/repositorio";
import { RepositorioSupabase } from "@/lib/dados/supabase";
import { formatarReais } from "@/lib/formato";
import { resumir } from "@/lib/resumo";
import { sorteador } from "@/lib/sorteio";
import { novaPessoa, supabaseLocal } from "./local";

/**
 * O aceite da Etapa 7: "o total da tela bate, centavo por centavo, com um
 * select sum(...) no banco". A tela mostra o resumir() do que o repositório
 * traz; aqui, essa conta é conferida com o SQL do próprio Postgres — num mês
 * com mais lançamentos do que cabem numa resposta da API (1.000), centavos
 * quebrados, valores enormes, receitas, previstos e lançamentos na beirada
 * do mês. Roda no CI, com o Supabase local.
 *
 * E o da Etapa 9, no mesmo mês: "um mês de teste com receitas e despesas
 * fecha no saldo esperado" — o realizado e o previsto, cada um com o seu SQL.
 */
const local = supabaseLocal();
const bancoUrl = process.env.SUPABASE_TESTE_BANCO_URL;

const NO_MES = 1_234;
const DESPESA_PAGA_DE_NOVEMBRO = `
  familia_id = $1 and tipo = 'despesa' and status = 'pago'
  and data >= '2026-11-01' and data < '2026-12-01'`;

describe.runIf(local && bancoUrl)("aceite: o total bate com o select sum(...) do banco", () => {
  const eu = novaPessoa("eu-aceite");
  const ana = novaPessoa("ana-aceite");
  const banco = new pg.Client({ connectionString: bancoUrl });
  let familia: string;
  let lancamentos: Lancamento[];

  /** Pergunta direto ao Postgres, por cima do app (o usuário postgres não passa pelo RLS). */
  async function sql<T extends object>(consulta: string): Promise<T[]> {
    return (await banco.query<T>(consulta, [familia])).rows;
  }

  beforeAll(async () => {
    await banco.connect();
    familia = await local!.novaFamilia("Família do Aceite");
    await local!.convidar(familia, eu.email, "Eu", "admin");
    await local!.convidar(familia, ana.email, "Ana");
    await local!.criarConta(eu);
    await local!.criarConta(ana);

    const daFamilia = async (tabela: string) => {
      const { data, error } = await local!.admin.from(tabela).select("id").eq("familia_id", familia);
      if (error) throw error;
      return data.map((linha: { id: string }) => linha.id);
    };
    const [contas, membros] = await Promise.all(["contas", "membros"].map(daFamilia));
    const { data: categorias, error } = await local!.admin
      .from("categorias")
      .select("id, tipo")
      .eq("familia_id", familia);
    if (error) throw error;
    // A receita vai para uma categoria de receita, e o gasto para uma de despesa (a FK confere)
    const doTipo = (tipo: string) => categorias.filter((categoria) => categoria.tipo === tipo).map((c) => c.id);
    const categoriasDo = { despesa: doTipo("despesa"), receita: doTipo("receita") };

    const sorteio = sorteador(7);
    const lancamento = (data: string) => {
      const tipo = sorteio.um(["despesa", "despesa", "despesa", "despesa", "receita"] as const);
      return {
        familia_id: familia,
        tipo,
        status: sorteio.um(["pago", "pago", "pago", "pago", "previsto"]),
        // Centavos quebrados de todo tipo, e de vez em quando um valor enorme
        valor_centavos:
          sorteio.inteiro(0, 30) === 0 ? sorteio.inteiro(100_000_000, 1_000_000_000) : sorteio.inteiro(1, 99_999),
        data,
        descricao: `lançamento ${sorteio.inteiro(1, 999)}`,
        categoria_id: sorteio.um(categoriasDo[tipo]),
        conta_id: sorteio.um([...contas, null]),
        pago_por: sorteio.um([...membros, null]),
      };
    };
    const dia = () => `2026-11-${String(sorteio.inteiro(1, 30)).padStart(2, "0")}`;
    const linhas = [
      ...Array.from({ length: NO_MES }, () => lancamento(dia())),
      // A beirada: 01/11 e 30/11 entram; 31/10 e 01/12, não
      ...["2026-11-01", "2026-11-30", "2026-10-31", "2026-12-01"].flatMap((data) => [
        lancamento(data),
        lancamento(data),
      ]),
    ];
    // Em blocos, como uma importação faria; cada bloco nasce com o mesmo criado_em,
    // o que testa o desempate da paginação
    for (let inicio = 0; inicio < linhas.length; inicio += 500) {
      const { error } = await local!.admin.from("lancamentos").insert(linhas.slice(inicio, inicio + 500));
      if (error) throw error;
    }

    // O que a tela recebe: o repositório, logado como membro da família
    const repo = new RepositorioSupabase(await local!.entrar(eu));
    lancamentos = await repo.lancamentosDoMes("2026-11");
  }, 60_000);

  afterAll(async () => {
    if (familia) await local!.apagarFamilia(familia);
    await banco.end();
  });

  it("o mês vem inteiro, sem repetir nada, mesmo passando de 1.000 lançamentos", async () => {
    const [{ quantos }] = await sql<{ quantos: number }>(`
      select count(*)::int as quantos from public.lancamentos
      where familia_id = $1 and data >= '2026-11-01' and data < '2026-12-01'`);
    expect(quantos).toBe(NO_MES + 4);
    expect(lancamentos).toHaveLength(quantos);
    expect(new Set(lancamentos.map((lancamento) => lancamento.id)).size).toBe(quantos);
  });

  it("o total do mês é o select sum(...), centavo por centavo", async () => {
    const [{ total }] = await sql<{ total: string }>(`
      select coalesce(sum(valor_centavos), 0)::text as total
      from public.lancamentos where ${DESPESA_PAGA_DE_NOVEMBRO}`);
    const resumo = resumir(lancamentos);
    expect(resumo.despesasCentavos).toBe(Number(total));
    // E o que a tela escreve
    expect(formatarReais(resumo.despesasCentavos)).toBe(formatarReais(Number(total)));
  });

  it("por categoria e por pessoa, também", async () => {
    const porCategoria = await sql<{ chave: string; total: string }>(`
      select categoria_id as chave, sum(valor_centavos)::text as total
      from public.lancamentos where ${DESPESA_PAGA_DE_NOVEMBRO}
      group by categoria_id`);
    const porPessoa = await sql<{ chave: string | null; total: string }>(`
      select pago_por as chave, sum(valor_centavos)::text as total
      from public.lancamentos where ${DESPESA_PAGA_DE_NOVEMBRO}
      group by pago_por`);

    const comoMapa = (linhas: { chave: string | null; total: string }[]) =>
      new Map(linhas.map(({ chave, total }) => [chave, Number(total)]));
    const resumo = resumir(lancamentos);
    expect(new Map(resumo.porCategoria.map((c) => [c.categoriaId, c.totalCentavos]))).toEqual(
      comoMapa(porCategoria),
    );
    expect(new Map(resumo.porPessoa.map((p) => [p.membroId, p.totalCentavos]))).toEqual(comoMapa(porPessoa));
  });

  it("o saldo fecha: entrou − saiu, o realizado e o previsto, cada um com o seu select sum(...)", async () => {
    const [banco] = await sql<Record<string, string>>(`
      select
        coalesce(sum(valor_centavos) filter (where tipo = 'receita' and status = 'pago'), 0)::text as receitas,
        coalesce(sum(valor_centavos) filter (where tipo = 'despesa' and status = 'pago'), 0)::text as despesas,
        coalesce(sum(valor_centavos) filter (where tipo = 'receita' and status = 'previsto'), 0)::text as receitas_previstas,
        coalesce(sum(valor_centavos) filter (where tipo = 'despesa' and status = 'previsto'), 0)::text as despesas_previstas,
        coalesce(sum(case when tipo = 'receita' then valor_centavos else -valor_centavos end)
          filter (where status = 'pago'), 0)::text as saldo,
        coalesce(sum(case when tipo = 'receita' then valor_centavos else -valor_centavos end), 0)::text as saldo_previsto
      from public.lancamentos
      where familia_id = $1 and data >= '2026-11-01' and data < '2026-12-01'`);

    const resumo = resumir(lancamentos);
    // O mês sorteado tem de tudo: receitas e previstos dos dois tipos
    expect(Number(banco.receitas)).toBeGreaterThan(0);
    expect(Number(banco.receitas_previstas)).toBeGreaterThan(0);
    expect({
      receitas: resumo.receitasCentavos,
      despesas: resumo.despesasCentavos,
      receitas_previstas: resumo.receitasPrevistasCentavos,
      despesas_previstas: resumo.despesasPrevistasCentavos,
      saldo: resumo.saldoCentavos,
      saldo_previsto: resumo.saldoPrevistoCentavos,
    }).toEqual(Object.fromEntries(Object.entries(banco).map(([chave, valor]) => [chave, Number(valor)])));
  });
});
