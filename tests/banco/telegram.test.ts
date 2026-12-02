import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * O banco do bot do Telegram (Etapa 17), num Postgres de verdade, em memória:
 * o código de 6 dígitos que o app gera, o vínculo que o bot cria com ele, a
 * prévia que espera o ✅ e o rate limit. O app só alcança o código e o
 * vínculo, com o RLS de sempre; o resto é da service_role, pelas funções bot_*.
 */
const base = readFileSync(new URL("./supabase-base.sql", import.meta.url), "utf8");
const pastaMigracoes = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
const migracoes = readdirSync(pastaMigracoes)
  .filter((arquivo) => arquivo.endsWith(".sql"))
  .sort()
  .map((arquivo) => readFileSync(pastaMigracoes + arquivo, "utf8"));

const FAMILIA_A = "f000000a-0000-4000-8000-000000000000";
const FAMILIA_B = "f000000b-0000-4000-8000-000000000000";
const ADMIN_A = "0000000a-0000-4000-8000-000000000001";
const MEMBRO_A = "0000000a-0000-4000-8000-000000000002";
const ADMIN_B = "0000000b-0000-4000-8000-000000000001";
const M_ADMIN_A = "a000000a-0000-4000-8000-000000000001";
const M_MEMBRO_A = "a000000a-0000-4000-8000-000000000002";
const M_ADMIN_B = "a000000b-0000-4000-8000-000000000001";

// Os usuários do Telegram (from.id)
const TG_ADMIN_A = 1001;
const TG_MEMBRO_A = 1002;
const TG_ADMIN_B = 2001;
const TG_ESTRANHO = 9999;

let db: PGlite;

/** Roda a ação logado como `usuario` (authenticated), sem login (anon) se null, ou como a chave secreta. */
async function como<T>(usuario: string | null | "service_role", acao: () => Promise<T>): Promise<T> {
  if (usuario === "service_role") {
    await db.exec("set role service_role");
  } else {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [usuario ?? ""]);
    await db.exec(usuario ? "set role authenticated" : "set role anon");
  }
  try {
    return await acao();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

const peloBot = <T>(acao: () => Promise<T>) => como("service_role", acao);

/** O membro gera o código dele, como o app faz: diz só de quem é. */
async function gerarCodigo(usuario: string, membro: string, familia: string): Promise<string> {
  return como(usuario, async () => {
    await db.query("delete from telegram_codigos where membro_id = $1", [membro]);
    const { rows } = await db.query<{ codigo: string }>(
      "insert into telegram_codigos (membro_id, familia_id) values ($1, $2) returning codigo",
      [membro, familia],
    );
    return rows[0].codigo;
  });
}

async function vincular(telegramId: number, codigo: string, nome = "Pessoa"): Promise<string | null> {
  const { rows } = await peloBot(() =>
    db.query<{ apelido: string | null }>("select bot_vincular($1, $2, $3) as apelido", [telegramId, nome, codigo]),
  );
  return rows[0].apelido;
}

async function categoria(familia: string, nome: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "select id from categorias where familia_id = $1 and nome = $2",
    [familia, nome],
  );
  return rows[0].id;
}

function lancamento(categoriaId: string, extra: Record<string, unknown> = {}) {
  return {
    tipo: "despesa",
    valor_centavos: 5000,
    data: "2026-12-02",
    descricao: "ifood",
    categoria_id: categoriaId,
    conta_id: null,
    pago_por: null,
    tags: [],
    ...extra,
  };
}

async function guardarPrevia(telegramId: number, lancamentos: unknown[]): Promise<string | null> {
  const { rows } = await peloBot(() =>
    db.query<{ id: string | null }>("select bot_guardar_previa($1, $2::jsonb) as id", [
      telegramId,
      JSON.stringify(lancamentos),
    ]),
  );
  return rows[0].id;
}

async function confirmar(telegramId: number, previa: string): Promise<number> {
  const { rows } = await peloBot(() =>
    db.query<{ gravados: number }>("select bot_confirmar($1, $2) as gravados", [telegramId, previa]),
  );
  return rows[0].gravados;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(base);
  for (const migracao of migracoes) await db.exec(migracao);

  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN_A}', 'admin.a@exemplo.com'),
      ('${MEMBRO_A}', 'membro.a@exemplo.com'),
      ('${ADMIN_B}', 'admin.b@exemplo.com');

    insert into familias (id, nome) values
      ('${FAMILIA_A}', 'Família A'),
      ('${FAMILIA_B}', 'Família B');

    insert into membros (id, familia_id, user_id, apelido, papel) values
      ('${M_ADMIN_A}', '${FAMILIA_A}', '${ADMIN_A}', 'Admin A', 'admin'),
      ('${M_MEMBRO_A}', '${FAMILIA_A}', '${MEMBRO_A}', 'Membro A', 'membro'),
      ('${M_ADMIN_B}', '${FAMILIA_B}', '${ADMIN_B}', 'Admin B', 'admin');
  `);
});

beforeEach(async () => {
  await db.exec(`
    delete from telegram_vinculos;
    delete from telegram_codigos;
    delete from telegram_limites;
    delete from lancamentos;
  `);
});

describe("o código para ligar o Telegram", () => {
  it("o membro gera o próprio: seis dígitos, que valem 10 minutos", async () => {
    const { rows } = await como(ADMIN_A, async () => {
      await db.query("insert into telegram_codigos (membro_id, familia_id) values ($1, $2)", [M_ADMIN_A, FAMILIA_A]);
      return db.query<{ codigo: string; minutos: number }>(
        "select codigo, round(extract(epoch from expira_em - now()) / 60)::int as minutos from telegram_codigos",
      );
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].codigo).toMatch(/^\d{6}$/);
    expect(rows[0].minutos).toBe(10);
  });

  it("o código e a validade vêm do banco: o app não escolhe nem estica", async () => {
    await como(ADMIN_A, async () => {
      await expect(
        db.query("insert into telegram_codigos (membro_id, familia_id, codigo) values ($1, $2, '123456')", [
          M_ADMIN_A,
          FAMILIA_A,
        ]),
      ).rejects.toThrow(/permission denied/);
      await expect(
        db.query(
          "insert into telegram_codigos (membro_id, familia_id, expira_em) values ($1, $2, now() + interval '1 year')",
          [M_ADMIN_A, FAMILIA_A],
        ),
      ).rejects.toThrow(/permission denied/);
      await db.query("insert into telegram_codigos (membro_id, familia_id) values ($1, $2)", [M_ADMIN_A, FAMILIA_A]);
      await expect(
        db.query("update telegram_codigos set expira_em = now() + interval '1 year' where membro_id = $1", [M_ADMIN_A]),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it("ninguém gera código em nome de outro membro, nem de outra família", async () => {
    const gerar = (membro: string, familia: string) =>
      db.query("insert into telegram_codigos (membro_id, familia_id) values ($1, $2)", [membro, familia]);
    await expect(como(ADMIN_A, () => gerar(M_MEMBRO_A, FAMILIA_A))).rejects.toThrow(/row-level security/);
    await expect(como(ADMIN_A, () => gerar(M_ADMIN_B, FAMILIA_B))).rejects.toThrow(/row-level security/);
  });

  it("cada um só vê o próprio código — nem o admin vê o dos outros", async () => {
    await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A);
    await gerarCodigo(ADMIN_B, M_ADMIN_B, FAMILIA_B);
    const { rows } = await como(ADMIN_A, () => db.query("select codigo from telegram_codigos"));
    expect(rows).toHaveLength(0);
    const doMembro = await como(MEMBRO_A, () => db.query("select codigo from telegram_codigos"));
    expect(doMembro.rows).toHaveLength(1);
  });

  it("sem login, nada", async () => {
    for (const tabela of ["telegram_codigos", "telegram_vinculos", "telegram_previas", "telegram_limites"]) {
      await expect(como(null, () => db.query(`select 1 from ${tabela}`)), tabela).rejects.toThrow(/permission denied/);
    }
  });
});

describe("o vínculo: o código vira o Telegram ligado ao membro", () => {
  it("com o código que vale, o bot liga o Telegram ao membro e diz o apelido", async () => {
    const codigo = await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A);
    expect(await vincular(TG_MEMBRO_A, codigo, "Membro no Telegram")).toBe("Membro A");

    const { rows } = await db.query("select familia_id, membro_id, telegram_id, nome from telegram_vinculos");
    expect(rows).toEqual([
      { familia_id: FAMILIA_A, membro_id: M_MEMBRO_A, telegram_id: TG_MEMBRO_A, nome: "Membro no Telegram" },
    ]);
  });

  it("o código vale uma vez só", async () => {
    const codigo = await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A);
    expect(await vincular(TG_MEMBRO_A, codigo)).toBe("Membro A");
    expect(await vincular(TG_ESTRANHO, codigo)).toBeNull();
    const { rows } = await db.query("select telegram_id from telegram_vinculos");
    expect(rows).toEqual([{ telegram_id: TG_MEMBRO_A }]);
  });

  it("código errado ou vencido não liga nada", async () => {
    const codigo = await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A);
    const errado = codigo === "000000" ? "000001" : "000000";
    expect(await vincular(TG_ESTRANHO, errado)).toBeNull();

    // O relógio andou 11 minutos (o check deixa: criado_em anda junto)
    await db.query(
      "update telegram_codigos set criado_em = criado_em - interval '11 minutes', expira_em = expira_em - interval '11 minutes'",
    );
    expect(await vincular(TG_MEMBRO_A, codigo)).toBeNull();
    const { rows } = await db.query("select 1 from telegram_vinculos");
    expect(rows).toHaveLength(0);
  });

  it("gerar de novo troca o código: o anterior deixa de valer", async () => {
    const primeiro = await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A);
    let segundo = await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A);
    while (segundo === primeiro) segundo = await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A);
    expect(await vincular(TG_MEMBRO_A, primeiro)).toBeNull();
    expect(await vincular(TG_MEMBRO_A, segundo)).toBe("Membro A");
  });

  it("o mesmo Telegram com o código de outro membro passa a falar por ele", async () => {
    expect(await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A))).toBe("Membro A");
    expect(await vincular(TG_MEMBRO_A, await gerarCodigo(ADMIN_A, M_ADMIN_A, FAMILIA_A))).toBe("Admin A");
    const { rows } = await db.query("select membro_id from telegram_vinculos");
    expect(rows).toEqual([{ membro_id: M_ADMIN_A }]);
  });

  it("a família vê quem está ligado, sem o id do Telegram; a outra família não vê nada", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A), "Membro no Telegram");
    const { rows } = await como(ADMIN_A, () => db.query("select membro_id, nome from telegram_vinculos"));
    expect(rows).toEqual([{ membro_id: M_MEMBRO_A, nome: "Membro no Telegram" }]);
    await expect(como(ADMIN_A, () => db.query("select telegram_id from telegram_vinculos"))).rejects.toThrow(
      /permission denied/,
    );
    const daOutra = await como(ADMIN_B, () => db.query("select id from telegram_vinculos"));
    expect(daOutra.rows).toHaveLength(0);
  });

  it("o app não cria nem muda vínculo: só o bot, com o código", async () => {
    await expect(
      como(ADMIN_A, () =>
        db.query("insert into telegram_vinculos (familia_id, membro_id, telegram_id, nome) values ($1, $2, 5, 'x')", [
          FAMILIA_A,
          M_ADMIN_A,
        ]),
      ),
    ).rejects.toThrow(/permission denied/);
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    await expect(
      como(MEMBRO_A, () => db.query("update telegram_vinculos set membro_id = $1", [M_ADMIN_A])),
    ).rejects.toThrow(/permission denied/);
  });

  it("cada um desliga o próprio Telegram; o admin desliga qualquer um da família; ninguém o da outra", async () => {
    await vincular(TG_ADMIN_A, await gerarCodigo(ADMIN_A, M_ADMIN_A, FAMILIA_A));
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    await vincular(TG_ADMIN_B, await gerarCodigo(ADMIN_B, M_ADMIN_B, FAMILIA_B));
    const apagar = (telegramId: number) =>
      db.query("delete from telegram_vinculos where id = (select id from telegram_vinculos where membro_id = $1)", [
        telegramId === TG_ADMIN_A ? M_ADMIN_A : telegramId === TG_MEMBRO_A ? M_MEMBRO_A : M_ADMIN_B,
      ]);

    // O membro comum não desliga o do admin
    expect((await como(MEMBRO_A, () => apagar(TG_ADMIN_A))).affectedRows).toBe(0);
    // O admin A não alcança o da família B
    expect((await como(ADMIN_A, () => apagar(TG_ADMIN_B))).affectedRows).toBe(0);
    // O admin desliga o do membro; o membro, o próprio (agora não há mais)
    expect((await como(ADMIN_A, () => apagar(TG_MEMBRO_A))).affectedRows).toBe(1);
    expect((await como(ADMIN_A, () => apagar(TG_ADMIN_A))).affectedRows).toBe(1);
    const { rows } = await db.query<{ telegram_id: number }>("select telegram_id from telegram_vinculos");
    expect(rows).toEqual([{ telegram_id: TG_ADMIN_B }]);
  });

  it("remover o membro da família desliga o Telegram dele", async () => {
    await db.exec(
      `insert into auth.users (id, email) values ('0000000a-0000-4000-8000-000000000003', 'sai@exemplo.com');
       insert into membros (id, familia_id, user_id, apelido)
       values ('a000000a-0000-4000-8000-000000000003', '${FAMILIA_A}', '0000000a-0000-4000-8000-000000000003', 'Sai');`,
    );
    const codigo = await gerarCodigo(
      "0000000a-0000-4000-8000-000000000003",
      "a000000a-0000-4000-8000-000000000003",
      FAMILIA_A,
    );
    expect(await vincular(4242, codigo)).toBe("Sai");
    await db.query("delete from membros where id = 'a000000a-0000-4000-8000-000000000003'");
    const { rows } = await db.query("select 1 from telegram_vinculos");
    expect(rows).toHaveLength(0);
  });
});

describe("as funções do bot", () => {
  it("só a chave secreta (service_role) executa: nem o membro logado, nem sem login", async () => {
    const chamadas = [
      "select bot_permitir('x', 1, 60)",
      "select bot_vincular(1, 'x', '123456')",
      "select bot_contexto(1)",
      "select bot_guardar_previa(1, '[]'::jsonb)",
      "select bot_confirmar(1, gen_random_uuid())",
      "select bot_descartar(1, gen_random_uuid())",
    ];
    for (const usuario of [ADMIN_A, null]) {
      for (const chamada of chamadas) {
        await expect(como(usuario, () => db.query(chamada)), chamada).rejects.toThrow(/permission denied/);
      }
    }
  });

  it("o contexto: quem é no app e o catálogo da família dele — e nada para quem não está ligado", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    await db.query("insert into contas (familia_id, nome, tipo) values ($1, 'Pix', 'conta')", [FAMILIA_A]);
    await db.query("insert into regras (familia_id, termo, categoria_id) values ($1, 'seu ze', $2)", [
      FAMILIA_A,
      await categoria(FAMILIA_A, "Mercado"),
    ]);

    const { rows } = await peloBot(() =>
      db.query<{ contexto: Record<string, unknown> | null }>("select bot_contexto($1) as contexto", [TG_MEMBRO_A]),
    );
    const contexto = rows[0].contexto as {
      membroId: string;
      apelido: string;
      categorias: { id: string }[];
      contas: { nome: string }[];
      regras: { termo: string }[];
    };
    expect(contexto.membroId).toBe(M_MEMBRO_A);
    expect(contexto.apelido).toBe("Membro A");
    expect(contexto.categorias).toHaveLength(15);
    const daFamilia = await db.query<{ id: string }>("select id from categorias where familia_id = $1", [FAMILIA_A]);
    expect(new Set(contexto.categorias.map((c) => c.id))).toEqual(new Set(daFamilia.rows.map((c) => c.id)));
    expect(contexto.contas.map((c) => c.nome)).toEqual(["Pix"]);
    expect(contexto.regras.map((r) => r.termo)).toEqual(["seu ze"]);

    const estranho = await peloBot(() => db.query<{ contexto: unknown }>("select bot_contexto($1) as contexto", [TG_ESTRANHO]));
    expect(estranho.rows[0].contexto).toBeNull();
    await db.exec("delete from regras; delete from contas;");
  });

  it("o ✅ grava em nome de quem mandou, e a prévia some", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    const delivery = await categoria(FAMILIA_A, "Delivery e restaurantes");
    const previa = await guardarPrevia(TG_MEMBRO_A, [
      lancamento(delivery, { pago_por: M_MEMBRO_A, tags: ["viagem-praia"] }),
    ]);
    expect(previa).not.toBeNull();

    expect(await confirmar(TG_MEMBRO_A, previa!)).toBe(1);
    const { rows } = await db.query(
      `select familia_id, tipo, valor_centavos::int as valor, data::text, descricao, categoria_id, pago_por,
         criado_por, status, tags from lancamentos`,
    );
    expect(rows).toEqual([
      {
        familia_id: FAMILIA_A,
        tipo: "despesa",
        valor: 5000,
        data: "2026-12-02",
        descricao: "ifood",
        categoria_id: delivery,
        pago_por: M_MEMBRO_A,
        criado_por: MEMBRO_A,
        status: "pago",
        tags: ["viagem-praia"],
      },
    ]);
    // Apertar de novo não grava em dobro
    expect(await confirmar(TG_MEMBRO_A, previa!)).toBe(0);
    expect((await db.query("select 1 from lancamentos")).rows).toHaveLength(1);
  });

  it("a compra parcelada entra inteira, com as parcelas ligadas", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    const moradia = await categoria(FAMILIA_A, "Moradia");
    const parcelamento = "00000000-0000-4000-8000-0000000000bb";
    const parcelas = [1, 2, 3].map((numero) =>
      lancamento(moradia, {
        valor_centavos: numero === 1 ? 3334 : 3333,
        data: `2026-${String(11 + numero).padStart(2, "0")}-02`.replace("2026-13", "2027-01").replace("2026-14", "2027-02"),
        descricao: "geladeira",
        parcelamento_id: parcelamento,
        parcela_num: numero,
        parcela_total: 3,
      }),
    );
    const previa = await guardarPrevia(TG_MEMBRO_A, parcelas);
    expect(await confirmar(TG_MEMBRO_A, previa!)).toBe(3);
    const { rows } = await db.query<{ soma: number; parcelas: number }>(
      "select sum(valor_centavos)::int as soma, count(distinct parcela_num)::int as parcelas from lancamentos where parcelamento_id = $1",
      [parcelamento],
    );
    expect(rows[0]).toEqual({ soma: 10000, parcelas: 3 });
  });

  it("só quem mandou confirma: outra pessoa, mesmo da família, não grava a prévia dele", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    await vincular(TG_ADMIN_A, await gerarCodigo(ADMIN_A, M_ADMIN_A, FAMILIA_A));
    const previa = await guardarPrevia(TG_MEMBRO_A, [lancamento(await categoria(FAMILIA_A, "Mercado"))]);
    expect(await confirmar(TG_ADMIN_A, previa!)).toBe(0);
    expect(await confirmar(TG_ESTRANHO, previa!)).toBe(0);
    expect(await confirmar(TG_MEMBRO_A, previa!)).toBe(1);
  });

  it("quem não está ligado nem guarda prévia", async () => {
    expect(await guardarPrevia(TG_ESTRANHO, [lancamento(await categoria(FAMILIA_A, "Mercado"))])).toBeNull();
    expect((await db.query("select 1 from telegram_previas")).rows).toHaveLength(0);
  });

  it("a FK composta vale também para o bot: categoria de outra família não entra, e a prévia fica", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    const previa = await guardarPrevia(TG_MEMBRO_A, [lancamento(await categoria(FAMILIA_B, "Mercado"))]);
    await expect(confirmar(TG_MEMBRO_A, previa!)).rejects.toThrow(/foreign key/);
    expect((await db.query("select 1 from lancamentos")).rows).toHaveLength(0);
    expect((await db.query("select 1 from telegram_previas where id = $1", [previa])).rows).toHaveLength(1);
  });

  it("as regras do lançamento valem para o bot: valor fora da faixa, tag fora do formato", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    const mercado = await categoria(FAMILIA_A, "Mercado");
    for (const errado of [{ valor_centavos: 0 }, { tags: ["Viagem Praia"] }]) {
      const previa = await guardarPrevia(TG_MEMBRO_A, [lancamento(mercado, errado)]);
      await expect(confirmar(TG_MEMBRO_A, previa!)).rejects.toThrow(/check constraint/);
    }
    expect((await db.query("select 1 from lancamentos")).rows).toHaveLength(0);
  });

  it("a prévia vence em um dia", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    const previa = await guardarPrevia(TG_MEMBRO_A, [lancamento(await categoria(FAMILIA_A, "Mercado"))]);
    await db.query("update telegram_previas set criado_em = now() - interval '25 hours'");
    expect(await confirmar(TG_MEMBRO_A, previa!)).toBe(0);
    // A próxima prévia guardada leva as vencidas embora
    await guardarPrevia(TG_MEMBRO_A, [lancamento(await categoria(FAMILIA_A, "Mercado"))]);
    expect((await db.query("select 1 from telegram_previas where id = $1", [previa])).rows).toHaveLength(0);
  });

  it("o ✏️ descarta sem gravar; e desligar o Telegram leva as prévias que esperavam", async () => {
    await vincular(TG_MEMBRO_A, await gerarCodigo(MEMBRO_A, M_MEMBRO_A, FAMILIA_A));
    const mercado = await categoria(FAMILIA_A, "Mercado");
    const descartar = async (telegramId: number, previa: string) => {
      const { rows } = await peloBot(() =>
        db.query<{ ok: boolean }>("select bot_descartar($1, $2) as ok", [telegramId, previa]),
      );
      return rows[0].ok;
    };

    const primeira = await guardarPrevia(TG_MEMBRO_A, [lancamento(mercado)]);
    expect(await descartar(TG_ESTRANHO, primeira!)).toBe(false);
    expect(await descartar(TG_MEMBRO_A, primeira!)).toBe(true);
    expect(await confirmar(TG_MEMBRO_A, primeira!)).toBe(0);

    const segunda = await guardarPrevia(TG_MEMBRO_A, [lancamento(mercado)]);
    await como(MEMBRO_A, () => db.query("delete from telegram_vinculos"));
    expect(await confirmar(TG_MEMBRO_A, segunda!)).toBe(0);
    expect((await db.query("select 1 from telegram_previas")).rows).toHaveLength(0);
    expect((await db.query("select 1 from lancamentos")).rows).toHaveLength(0);
  });

  it("o rate limit: cabe o limite na janela; passou, recusa; a janela vence e recomeça", async () => {
    const permitir = async (chave: string) => {
      const { rows } = await peloBot(() =>
        db.query<{ ok: boolean }>("select bot_permitir($1, 3, 60) as ok", [chave]),
      );
      return rows[0].ok;
    };
    const respostas = [];
    for (let vez = 0; vez < 5; vez++) respostas.push(await permitir("chat:1"));
    expect(respostas).toEqual([true, true, true, false, false]);
    // Outra chave tem a sua conta
    expect(await permitir("chat:2")).toBe(true);
    // Passou um minuto
    await db.query("update telegram_limites set janela_inicio = janela_inicio - interval '61 seconds'");
    expect(await permitir("chat:1")).toBe(true);
  });

  it("o app não alcança as prévias nem os limites", async () => {
    for (const tabela of ["telegram_previas", "telegram_limites"]) {
      await expect(como(ADMIN_A, () => db.query(`select 1 from ${tabela}`)), tabela).rejects.toThrow(
        /permission denied/,
      );
    }
  });
});
