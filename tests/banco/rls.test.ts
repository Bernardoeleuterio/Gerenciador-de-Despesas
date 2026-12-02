import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { CATEGORIAS_PADRAO } from "@/lib/dados/categorias-padrao";

// Postgres de verdade, em memória: a base do Supabase + todas as migrações, em ordem.
const base = readFileSync(new URL("./supabase-base.sql", import.meta.url), "utf8");
const pastaMigracoes = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
const arquivos = readdirSync(pastaMigracoes)
  .filter((arquivo) => arquivo.endsWith(".sql"))
  .sort();
const migracoes = arquivos.map((arquivo) => readFileSync(pastaMigracoes + arquivo, "utf8"));

const TABELAS = [
  "familias",
  "membros",
  "convites",
  "contas",
  "categorias",
  "lancamentos",
  "recorrencias",
  "orcamentos",
  "metas",
  "movimentos_das_metas",
];

const FAMILIA_A = "f000000a-0000-4000-8000-000000000000";
const FAMILIA_B = "f000000b-0000-4000-8000-000000000000";
const ADMIN_A = "0000000a-0000-4000-8000-000000000001";
const MEMBRO_A = "0000000a-0000-4000-8000-000000000002";
const ADMIN_B = "0000000b-0000-4000-8000-000000000001";
const SEM_FAMILIA = "00000000-0000-4000-8000-000000000099";
const M_ADMIN_A = "a000000a-0000-4000-8000-000000000001";
const LANCAMENTO_B = "1000000b-0000-4000-8000-000000000001";

let db: PGlite;

/** Roda a ação logado como `usuario` (papel authenticated), ou sem login (anon) se for null. */
async function como<T>(usuario: string | null, acao: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [usuario ?? ""]);
  await db.exec(usuario ? "set role authenticated" : "set role anon");
  try {
    return await acao();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

async function categoria(familia: string, nome: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "select id from categorias where familia_id = $1 and nome = $2",
    [familia, nome],
  );
  return rows[0].id;
}

/** Lança uma despesa com o papel atual. Sem criadoPor, o banco usa auth.uid(). */
function lancar(dados: { familia: string; categoria: string; valor?: number; criadoPor?: string }) {
  return db.query<{ id: string }>(
    `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id, criado_por)
     values ($1, 'despesa', $2, current_date, 'teste', $3, coalesce($4::uuid, auth.uid()))
     returning id`,
    [dados.familia, dados.valor ?? 5000, dados.categoria, dados.criadoPor ?? null],
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(base);
  for (const migracao of migracoes) await db.exec(migracao);

  // Seed como superusuário, como o seed real (service role) fará na Etapa 4.
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN_A}', 'admin.a@exemplo.com'),
      ('${MEMBRO_A}', 'membro.a@exemplo.com'),
      ('${ADMIN_B}', 'admin.b@exemplo.com'),
      ('${SEM_FAMILIA}', 'ninguem@exemplo.com');

    insert into familias (id, nome) values
      ('${FAMILIA_A}', 'Família A'),
      ('${FAMILIA_B}', 'Família B');

    insert into membros (id, familia_id, user_id, apelido, papel) values
      ('${M_ADMIN_A}', '${FAMILIA_A}', '${ADMIN_A}', 'Admin A', 'admin'),
      (gen_random_uuid(), '${FAMILIA_A}', '${MEMBRO_A}', 'Membro A', 'membro'),
      (gen_random_uuid(), '${FAMILIA_B}', '${ADMIN_B}', 'Admin B', 'admin');
  `);

  await db.query(
    `insert into lancamentos (id, familia_id, tipo, valor_centavos, data, descricao, categoria_id)
     values ($1, $2, 'despesa', 12345, current_date, 'mercado da família B', $3)`,
    [LANCAMENTO_B, FAMILIA_B, await categoria(FAMILIA_B, "Mercado")],
  );
});

describe("schema", () => {
  it("toda família nasce com as categorias padrão: 12 de despesa e 3 de receita", async () => {
    for (const familia of [FAMILIA_A, FAMILIA_B]) {
      const { rows } = await db.query<{ tipo: string; total: number }>(
        "select tipo, count(*)::int as total from categorias where familia_id = $1 group by tipo order by tipo",
        [familia],
      );
      expect(rows).toEqual([
        { tipo: "despesa", total: 12 },
        { tipo: "receita", total: 3 },
      ]);
    }
  });

  it("as categorias do banco são as mesmas da demo", async () => {
    const { rows } = await db.query<{ nome: string; icone: string; tipo: string }>(
      "select nome, icone, tipo from categorias where familia_id = $1 order by nome",
      [FAMILIA_A],
    );
    const daDemo = [...CATEGORIAS_PADRAO].sort((a, b) => (a.nome < b.nome ? -1 : 1));
    expect(rows).toEqual(daDemo.map(({ nome, icone, tipo }) => ({ nome, icone, tipo })));
  });

  it("receita só aponta para categoria de receita, e despesa para categoria de despesa", async () => {
    const [mercado, salario] = await Promise.all([categoria(FAMILIA_A, "Mercado"), categoria(FAMILIA_A, "Salário")]);
    const inserir = (tipo: string, categoriaId: string) =>
      db.query<{ id: string }>(
        `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id)
         values ($1, $2, 350000, current_date, 'teste de tipo', $3) returning id`,
        [FAMILIA_A, tipo, categoriaId],
      );
    await expect(inserir("receita", mercado)).rejects.toThrow(/foreign key constraint/);
    await expect(inserir("despesa", salario)).rejects.toThrow(/foreign key constraint/);

    const { rows } = await inserir("receita", salario);
    // Trocar o tipo sem trocar a categoria, não; os dois juntos, sim
    await expect(db.query("update lancamentos set tipo = 'despesa' where id = $1", [rows[0].id])).rejects.toThrow(
      /foreign key constraint/,
    );
    await db.query("update lancamentos set tipo = 'despesa', categoria_id = $1 where id = $2", [mercado, rows[0].id]);
    await db.query("delete from lancamentos where id = $1", [rows[0].id]);
  });

  it("categoria com lançamentos não troca de tipo por baixo deles", async () => {
    const mercado = await categoria(FAMILIA_A, "Mercado");
    const { rows } = await lancar({ familia: FAMILIA_A, categoria: mercado });
    await expect(db.query("update categorias set tipo = 'receita' where id = $1", [mercado])).rejects.toThrow(
      /foreign key constraint/,
    );
    await db.query("delete from lancamentos where id = $1", [rows[0].id]);
  });

  it("recusa valor zero, negativo ou acima de R$ 10 milhões", async () => {
    const mercado = await categoria(FAMILIA_A, "Mercado");
    for (const valor of [0, -500, 1_000_000_001]) {
      await expect(lancar({ familia: FAMILIA_A, categoria: mercado, valor })).rejects.toThrow(
        /check constraint/,
      );
    }
  });

  it("parcela vem com os três campos, ou sem nenhum", async () => {
    const mercado = await categoria(FAMILIA_A, "Mercado");
    await expect(
      db.query(
        `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id, parcela_num)
         values ($1, 'despesa', 6000, current_date, 'geladeira', $2, 1)`,
        [FAMILIA_A, mercado],
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("numa compra parcelada, cada número de parcela aparece uma vez só", async () => {
    const mercado = await categoria(FAMILIA_A, "Mercado");
    const parcela = (numero: number) =>
      db.query(
        `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id,
           parcelamento_id, parcela_num, parcela_total)
         values ($1, 'despesa', 6000, current_date, 'geladeira', $2, '00000000-0000-4000-8000-0000000000aa', $3, 10)`,
        [FAMILIA_A, mercado, numero],
      );
    await parcela(1);
    await parcela(2);
    await expect(parcela(2)).rejects.toThrow(/duplicate key|unique/);
    await db.exec("delete from lancamentos where parcelamento_id = '00000000-0000-4000-8000-0000000000aa'");
  });

  it("as tags: minúsculas, sem acento, com hífen entre as partes, sem repetir e até dez", async () => {
    const mercado = await categoria(FAMILIA_A, "Mercado");
    const comTags = (tags: string[]) =>
      db.query<{ tags: string[] }>(
        `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id, tags)
         values ($1, 'despesa', 5000, current_date, 'pousada', $2, $3) returning tags`,
        [FAMILIA_A, mercado, tags],
      );
    const { rows } = await comTags(["viagem-praia", "natal-2026"]);
    expect(rows[0].tags).toEqual(["viagem-praia", "natal-2026"]);
    const semTag = await lancar({ familia: FAMILIA_A, categoria: mercado });
    const { rows: vazias } = await db.query<{ tags: string[] }>("select tags from lancamentos where id = $1", [
      semTag.rows[0].id,
    ]);
    expect(vazias[0].tags).toEqual([]);

    const recusadas = [
      ["Viagem"],
      ["viagem praia"],
      ["são-joão"],
      ["-praia"],
      ["praia--sul"],
      [""],
      ["a".repeat(41)],
      ["praia", "praia"],
      Array.from({ length: 11 }, (_, i) => `tag-${i}`),
    ];
    for (const tags of recusadas) await expect(comTags(tags), tags.join(",")).rejects.toThrow(/check constraint/);
    await expect(
      db.query(
        `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id, tags)
         values ($1, 'despesa', 5000, current_date, 'pousada', $2, array[null]::text[])`,
        [FAMILIA_A, mercado],
      ),
    ).rejects.toThrow(/check constraint/);
    await db.query("delete from lancamentos where familia_id = $1 and descricao = 'pousada'", [FAMILIA_A]);
    await db.query("delete from lancamentos where id = $1", [semTag.rows[0].id]);
  });

  it("a chave secreta (service_role) também grava lançamento — e o check das tags vale para ela", async () => {
    const mercado = await categoria(FAMILIA_A, "Mercado");
    const comTags = (tags: string[]) =>
      db.query(
        `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id, tags)
         values ($1, 'despesa', 5000, current_date, 'pela chave secreta', $2, $3)`,
        [FAMILIA_A, mercado, tags],
      );
    await db.exec("set role service_role");
    try {
      await comTags(["viagem-praia"]);
      await expect(comTags(["Viagem"])).rejects.toThrow(/check constraint/);
    } finally {
      await db.exec("reset role");
    }
    await db.query("delete from lancamentos where descricao = 'pela chave secreta'");
  });

  it("cartão exige fechamento e vencimento; conta comum não aceita esses dias", async () => {
    await expect(
      db.query("insert into contas (familia_id, nome, tipo) values ($1, 'Cartão', 'cartao')", [FAMILIA_A]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.query(
        "insert into contas (familia_id, nome, tipo, dia_fechamento, dia_vencimento) values ($1, 'Pix', 'conta', 5, 10)",
        [FAMILIA_A],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("RLS: uma família não enxerga a outra", () => {
  it("o membro só vê a própria família", async () => {
    const { rows } = await como(ADMIN_A, () => db.query<{ id: string }>("select id from familias"));
    expect(rows.map((linha) => linha.id)).toEqual([FAMILIA_A]);
  });

  it("não lê categorias nem lançamentos da outra família", async () => {
    await como(ADMIN_A, async () => {
      const categorias = await db.query<{ familia_id: string }>("select familia_id from categorias");
      expect(categorias.rows).toHaveLength(CATEGORIAS_PADRAO.length);
      expect(new Set(categorias.rows.map((linha) => linha.familia_id))).toEqual(new Set([FAMILIA_A]));

      const lancamento = await db.query("select id from lancamentos where id = $1", [LANCAMENTO_B]);
      expect(lancamento.rows).toHaveLength(0);
    });
  });

  it("não cria lançamento na outra família", async () => {
    const mercadoB = await categoria(FAMILIA_B, "Mercado");
    await expect(
      como(ADMIN_A, () => lancar({ familia: FAMILIA_B, categoria: mercadoB })),
    ).rejects.toThrow(/row-level security/);
  });

  it("não altera nem apaga lançamento da outra família", async () => {
    await como(ADMIN_A, async () => {
      const alterou = await db.query("update lancamentos set valor_centavos = 1 where id = $1", [LANCAMENTO_B]);
      const apagou = await db.query("delete from lancamentos where id = $1", [LANCAMENTO_B]);
      expect(alterou.affectedRows).toBe(0);
      expect(apagou.affectedRows).toBe(0);
    });
    const { rows } = await db.query<{ valor: number }>(
      "select valor_centavos::int as valor from lancamentos where id = $1",
      [LANCAMENTO_B],
    );
    expect(rows[0].valor).toBe(12345);
  });

  it("não aponta para categoria da outra família, mesmo lançando na própria", async () => {
    const mercadoB = await categoria(FAMILIA_B, "Mercado");
    await expect(
      como(ADMIN_A, () => lancar({ familia: FAMILIA_A, categoria: mercadoB })),
    ).rejects.toThrow(/foreign key/);
  });

  it("não move lançamento para outra família nem troca o autor", async () => {
    const mercadoA = await categoria(FAMILIA_A, "Mercado");
    await como(ADMIN_A, async () => {
      const { rows } = await lancar({ familia: FAMILIA_A, categoria: mercadoA });
      await expect(
        db.query("update lancamentos set familia_id = $1 where id = $2", [FAMILIA_B, rows[0].id]),
      ).rejects.toThrow(/permission denied/);
      await expect(
        db.query("update lancamentos set criado_por = $1 where id = $2", [MEMBRO_A, rows[0].id]),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it("muda as tags do próprio lançamento; as da outra família, nem vê", async () => {
    const mercadoA = await categoria(FAMILIA_A, "Mercado");
    await como(MEMBRO_A, async () => {
      const { rows } = await lancar({ familia: FAMILIA_A, categoria: mercadoA });
      const { rows: mudadas } = await db.query<{ tags: string[] }>(
        "update lancamentos set tags = $1 where id = $2 returning tags",
        [["viagem-praia"], rows[0].id],
      );
      expect(mudadas[0].tags).toEqual(["viagem-praia"]);
      const { rowCount } = await db.query("update lancamentos set tags = $1 where id = $2", [["invasao"], LANCAMENTO_B]);
      expect(rowCount).toBe(0);
      await db.query("delete from lancamentos where id = $1", [rows[0].id]);
    });
    const { rows } = await db.query<{ tags: string[] }>("select tags from lancamentos where id = $1", [LANCAMENTO_B]);
    expect(rows[0].tags).toEqual([]);
  });

  it("não lança em nome de outra pessoa", async () => {
    const mercadoA = await categoria(FAMILIA_A, "Mercado");
    await expect(
      como(ADMIN_A, () => lancar({ familia: FAMILIA_A, categoria: mercadoA, criadoPor: MEMBRO_A })),
    ).rejects.toThrow(/row-level security/);
  });

  it("quem não é de família nenhuma não vê nada", async () => {
    await como(SEM_FAMILIA, async () => {
      for (const tabela of TABELAS) {
        const { rows } = await db.query(`select * from ${tabela}`);
        expect(rows, tabela).toHaveLength(0);
      }
    });
  });

  it("sem login, não tem nem permissão de tabela", async () => {
    for (const tabela of TABELAS) {
      await expect(como(null, () => db.query(`select * from ${tabela}`))).rejects.toThrow(
        /permission denied/,
      );
    }
  });
});

describe("RLS: papéis dentro da família", () => {
  it("membro comum lança e vê os lançamentos de todos da família", async () => {
    const mercadoA = await categoria(FAMILIA_A, "Mercado");
    const doAdmin = await como(ADMIN_A, () => lancar({ familia: FAMILIA_A, categoria: mercadoA }));
    await como(MEMBRO_A, async () => {
      await lancar({ familia: FAMILIA_A, categoria: mercadoA });
      const { rows } = await db.query("select id from lancamentos where id = $1", [doAdmin.rows[0].id]);
      expect(rows).toHaveLength(1);
    });
  });

  it("só admin vê e cria convites", async () => {
    const convidar = () =>
      db.query("insert into convites (familia_id, email, apelido) values ($1, 'novo@exemplo.com', 'Novo')", [
        FAMILIA_A,
      ]);
    await expect(como(MEMBRO_A, convidar)).rejects.toThrow(/row-level security/);
    await como(ADMIN_A, convidar);
    const { rows } = await como(MEMBRO_A, () => db.query("select id from convites"));
    expect(rows).toHaveLength(0);
  });

  it("membro só nasce de convite: nem o admin insere membro pelo app", async () => {
    for (const usuario of [MEMBRO_A, ADMIN_A]) {
      await expect(
        como(usuario, () =>
          db.query("insert into membros (familia_id, user_id, apelido) values ($1, $2, 'Intruso')", [
            FAMILIA_A,
            SEM_FAMILIA,
          ]),
        ),
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("só admin remove membro, e nunca a si mesmo", async () => {
    const peloMembro = await como(MEMBRO_A, () => db.query("delete from membros where id = $1", [M_ADMIN_A]));
    expect(peloMembro.affectedRows).toBe(0);
    const aSiMesmo = await como(ADMIN_A, () => db.query("delete from membros where id = $1", [M_ADMIN_A]));
    expect(aSiMesmo.affectedRows).toBe(0);
  });

  it("o admin não tira o próprio papel de admin, mas muda o próprio apelido", async () => {
    await expect(
      como(ADMIN_A, () => db.query("update membros set papel = 'membro' where id = $1", [M_ADMIN_A])),
    ).rejects.toThrow(/row-level security/);
    const apelido = await como(ADMIN_A, () =>
      db.query("update membros set apelido = 'Admin A' where id = $1", [M_ADMIN_A]),
    );
    expect(apelido.affectedRows).toBe(1);
  });

  it("admin renomeia a família; membro comum não", async () => {
    const membro = await como(MEMBRO_A, () =>
      db.query("update familias set nome = 'Outro nome' where id = $1", [FAMILIA_A]),
    );
    expect(membro.affectedRows).toBe(0);
    const admin = await como(ADMIN_A, () =>
      db.query("update familias set nome = 'Família A (renomeada)' where id = $1", [FAMILIA_A]),
    );
    expect(admin.affectedRows).toBe(1);
  });

  it("ninguém cria nem apaga família pelo app", async () => {
    await expect(
      como(ADMIN_A, () => db.query("insert into familias (nome) values ('Nova')")),
    ).rejects.toThrow(/permission denied/);
    await expect(
      como(ADMIN_A, () => db.query("delete from familias where id = $1", [FAMILIA_A])),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("convites: só entra quem foi convidado", () => {
  const NOVA = "0000000a-0000-4000-8000-000000000003";
  const LENTA = "0000000a-0000-4000-8000-000000000004";
  const VOLTA = "0000000a-0000-4000-8000-000000000005";

  const convidar = (email: string, apelido: string, papel = "membro") =>
    como(ADMIN_A, () =>
      db.query("insert into convites (familia_id, email, apelido, papel) values ($1, $2, $3, $4)", [
        FAMILIA_A,
        email,
        apelido,
        papel,
      ]),
    );

  async function membroDe(usuario: string) {
    const { rows } = await db.query<{ familia_id: string; apelido: string; papel: string }>(
      "select familia_id, apelido, papel from membros where user_id = $1",
      [usuario],
    );
    return rows;
  }

  async function hook(email: string) {
    await db.exec("set role supabase_auth_admin");
    try {
      const { rows } = await db.query<{ resposta: unknown }>(
        "select public.antes_de_criar_usuario($1::jsonb) as resposta",
        [JSON.stringify({ metadata: { name: "before-user-created" }, user: { email } })],
      );
      return rows[0].resposta;
    } finally {
      await db.exec("reset role");
    }
  }

  it("conta nova, e-mail confirmado e convite: vira membro com o apelido e o papel do convite", async () => {
    await convidar("nova@exemplo.com", "Nova");
    await db.query(
      "insert into auth.users (id, email, email_confirmed_at) values ($1, 'nova@exemplo.com', now())",
      [NOVA],
    );
    expect(await membroDe(NOVA)).toEqual([{ familia_id: FAMILIA_A, apelido: "Nova", papel: "membro" }]);
    const { rows } = await db.query("select 1 from convites where email = 'nova@exemplo.com'");
    expect(rows).toHaveLength(0); // convite usado some
  });

  it("e-mail ainda não confirmado não entra; quando confirma, entra", async () => {
    await convidar("lenta@exemplo.com", "Lenta");
    await db.query("insert into auth.users (id, email) values ($1, 'lenta@exemplo.com')", [LENTA]);
    expect(await membroDe(LENTA)).toEqual([]);
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [LENTA]);
    expect(await membroDe(LENTA)).toHaveLength(1);
  });

  it("convite para quem já tem conta vale na hora", async () => {
    await db.query(
      "insert into auth.users (id, email, email_confirmed_at) values ($1, 'volta@exemplo.com', now())",
      [VOLTA],
    );
    expect(await membroDe(VOLTA)).toEqual([]);
    await convidar("volta@exemplo.com", "Volta", "admin");
    expect(await membroDe(VOLTA)).toEqual([{ familia_id: FAMILIA_A, apelido: "Volta", papel: "admin" }]);
  });

  it("hook do Auth: com convite, a conta pode nascer; sem convite, é recusada", async () => {
    await convidar("bia@exemplo.com", "Bia");
    expect(await hook("  Bia@Exemplo.com ")).toEqual({});
    expect(await hook("estranho@exemplo.com")).toMatchObject({
      error: { http_code: 403, message: expect.stringMatching(/só por convite/) },
    });
  });

  it("o app não chama o hook nem a função que aceita convites", async () => {
    for (const usuario of [ADMIN_A, null]) {
      await expect(
        como(usuario, () => db.query("select public.antes_de_criar_usuario('{}'::jsonb)")),
      ).rejects.toThrow(/permission denied/);
    }
    await expect(
      como(ADMIN_A, () => db.query("select privado.aceitar_convites($1, 'x@exemplo.com')", [ADMIN_A])),
    ).rejects.toThrow(/permission denied/);
  });

  it("o admin remove outro membro: o que ele pagou fica sem 'quem pagou', e ele deixa de ver a família", async () => {
    const {
      rows: [nova],
    } = await db.query<{ id: string }>("select id from membros where user_id = $1", [NOVA]);
    const {
      rows: [lancamento],
    } = await como(NOVA, async () =>
      db.query<{ id: string }>(
        `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id, pago_por)
         values ($1, 'despesa', 2500, current_date, 'pão', $2, $3) returning id`,
        [FAMILIA_A, await categoria(FAMILIA_A, "Mercado"), nova.id],
      ),
    );

    const removeu = await como(ADMIN_A, () => db.query("delete from membros where id = $1", [nova.id]));
    expect(removeu.affectedRows).toBe(1);

    const { rows } = await db.query<{ pago_por: string | null }>(
      "select pago_por from lancamentos where id = $1",
      [lancamento.id],
    );
    expect(rows).toEqual([{ pago_por: null }]);
    const visto = await como(NOVA, () => db.query("select id from lancamentos"));
    expect(visto.rows).toEqual([]);
  });
});

describe("regras de categoria", () => {
  const regra = (usuario: string | null, familia: string, termo: string, categoriaId: string) =>
    como(usuario, () =>
      db.query("insert into regras (familia_id, termo, categoria_id) values ($1, $2, $3) returning id", [
        familia,
        termo,
        categoriaId,
      ]),
    );

  it("qualquer membro ensina uma regra, e só a família dele vê", async () => {
    await regra(MEMBRO_A, FAMILIA_A, "seu ze", await categoria(FAMILIA_A, "Mercado"));
    const daA = await como(ADMIN_A, () => db.query<{ termo: string }>("select termo from regras"));
    expect(daA.rows).toEqual([{ termo: "seu ze" }]);
    const daB = await como(ADMIN_B, () => db.query("select termo from regras"));
    expect(daB.rows).toEqual([]);
  });

  it("não aponta para categoria de outra família (FK composta)", async () => {
    await expect(
      regra(ADMIN_A, FAMILIA_A, "posto x", await categoria(FAMILIA_B, "Transporte")),
    ).rejects.toThrow(/foreign key/);
  });

  it("nem cria regra na família dos outros", async () => {
    await expect(
      regra(ADMIN_A, FAMILIA_B, "invasao", await categoria(FAMILIA_B, "Lazer")),
    ).rejects.toThrow(/row-level security/);
  });

  it("um termo por família, e sempre minúsculo e sem espaço nas pontas", async () => {
    const mercado = await categoria(FAMILIA_A, "Mercado");
    await expect(regra(ADMIN_A, FAMILIA_A, "seu ze", mercado)).rejects.toThrow(/duplicate key/);
    await expect(regra(ADMIN_A, FAMILIA_A, "Feira Livre", mercado)).rejects.toThrow(/check/);
    await expect(regra(ADMIN_A, FAMILIA_A, " feira ", mercado)).rejects.toThrow(/check/);
  });

  it("trocar a categoria pode; trocar o termo ou a família, não", async () => {
    const lazer = await categoria(FAMILIA_A, "Lazer");
    const trocou = await como(MEMBRO_A, () =>
      db.query("update regras set categoria_id = $1 where termo = 'seu ze'", [lazer]),
    );
    expect(trocou.affectedRows).toBe(1);
    await expect(
      como(MEMBRO_A, () => db.query("update regras set termo = 'outro' where termo = 'seu ze'")),
    ).rejects.toThrow(/permission denied/);
  });

  it("sem login, nada", async () => {
    await expect(como(null, () => db.query("select * from regras"))).rejects.toThrow(/permission denied/);
  });
});


describe("tempo real", () => {
  it("só os lançamentos vão para o Realtime, com a chave primária como identidade", async () => {
    const { rows: publicadas } = await db.query<{ tablename: string }>(
      "select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by tablename",
    );
    expect(publicadas.map((linha) => linha.tablename)).toEqual(["lancamentos"]);

    // 'd' = default: na exclusão, o Realtime só recebe o id — nenhum dado
    const { rows: identidade } = await db.query<{ relreplident: string }>(
      "select relreplident from pg_class where oid = 'public.lancamentos'::regclass",
    );
    expect(identidade[0].relreplident).toBe("d");
  });
});

describe("migração das receitas, numa família que já existia", () => {
  it("a família ganha as 3 categorias de receita; uma que já tinha o nome fica com a dela", async () => {
    const antigo = new PGlite();
    await antigo.exec(base);
    const indice = arquivos.findIndex((arquivo) => arquivo.endsWith("_receitas.sql"));
    expect(indice).toBeGreaterThan(0);
    for (const migracao of migracoes.slice(0, indice)) await antigo.exec(migracao);

    // Como estava a produção: famílias só com as categorias de despesa, e
    // gastos lançados. Uma delas criou uma categoria "Salário" (de despesa).
    await antigo.exec(`
      insert into familias (id, nome) values ('${FAMILIA_A}', 'Família A'), ('${FAMILIA_B}', 'Família B');
      insert into categorias (familia_id, nome, icone) values ('${FAMILIA_B}', 'Salário', '🧾');
      insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id)
        select familia_id, 'despesa', 5000, current_date, 'mercado', id from categorias where nome = 'Mercado';
    `);
    for (const migracao of migracoes.slice(indice)) await antigo.exec(migracao);

    const receitas = async (familia: string) =>
      (
        await antigo.query<{ nome: string; tipo: string }>(
          "select nome, tipo from categorias where familia_id = $1 and nome in ('Salário', 'Renda extra', 'Outras receitas') order by nome",
          [familia],
        )
      ).rows;
    expect(await receitas(FAMILIA_A)).toEqual([
      { nome: "Outras receitas", tipo: "receita" },
      { nome: "Renda extra", tipo: "receita" },
      { nome: "Salário", tipo: "receita" },
    ]);
    expect(await receitas(FAMILIA_B)).toEqual([
      { nome: "Outras receitas", tipo: "receita" },
      { nome: "Renda extra", tipo: "receita" },
      { nome: "Salário", tipo: "despesa" },
    ]);
    // Os gastos de antes continuam lá, valendo
    const { rows } = await antigo.query<{ total: number }>("select count(*)::int as total from lancamentos");
    expect(rows[0].total).toBe(2);
    await antigo.close();
  });
});

describe("contas fixas", () => {
  let mes: string; // o primeiro dia do mês de hoje, em São Paulo
  let mesPassado: string;

  beforeAll(async () => {
    const { rows } = await db.query<{ mes: string; passado: string }>(
      `select privado.mes_de_hoje()::text as mes,
              (privado.mes_de_hoje() - interval '1 month')::date::text as passado`,
    );
    ({ mes, passado: mesPassado } = rows[0]);
  });

  /** Cria a conta fixa como `usuario`; devolve o id. */
  async function contaFixa(
    usuario: string,
    dados: { familia: string; descricao: string; categoria: string; dia: number; tipo?: string; valor?: number },
  ): Promise<string> {
    const { rows } = await como(usuario, () =>
      db.query<{ id: string }>(
        `insert into recorrencias (familia_id, tipo, descricao, valor_centavos, dia, categoria_id)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [dados.familia, dados.tipo ?? "despesa", dados.descricao, dados.valor ?? 10_000, dados.dia, dados.categoria],
      ),
    );
    return rows[0].id;
  }

  /** Chama a função da tela, como `usuario`; devolve quantos previstos criou. */
  async function gerar(usuario: string): Promise<number> {
    const { rows } = await como(usuario, () =>
      db.query<{ criados: number }>("select public.gerar_previstos_do_mes() as criados"),
    );
    return rows[0].criados;
  }

  /** Os lançamentos da conta fixa, vistos de fora do RLS. */
  async function lancamentosDa(recorrencia: string) {
    const { rows } = await db.query<{
      id: string;
      data: string;
      status: string;
      valor: number;
      descricao: string;
      criado_por: string;
    }>(
      `select id, data::text, status, valor_centavos::int as valor, descricao, criado_por
       from lancamentos where recorrencia_id = $1 order by data, criado_em`,
      [recorrencia],
    );
    return rows;
  }

  async function apagarTudo() {
    await db.exec("delete from lancamentos where recorrencia_id is not null; delete from recorrencias;");
  }

  it("o vencimento cai no dia; num mês mais curto, no último dia dele", async () => {
    const { rows } = await db.query<Record<string, string>>(`
      select privado.vencimento('2026-12-01', 10::smallint)::text as dez,
             privado.vencimento('2026-11-01', 31::smallint)::text as nov,
             privado.vencimento('2027-02-01', 30::smallint)::text as fev,
             privado.vencimento('2028-02-01', 31::smallint)::text as bissexto`);
    expect(rows[0]).toEqual({ dez: "2026-12-10", nov: "2026-11-30", fev: "2027-02-28", bissexto: "2028-02-29" });
  });

  it("cada família vê e mexe só nas próprias contas fixas", async () => {
    const aluguel = await contaFixa(ADMIN_A, {
      familia: FAMILIA_A,
      descricao: "aluguel",
      categoria: await categoria(FAMILIA_A, "Moradia"),
      dia: 10,
    });
    await como(ADMIN_B, async () => {
      expect((await db.query("select id from recorrencias")).rows).toEqual([]);
      expect((await db.query("update recorrencias set valor_centavos = 1 where id = $1", [aluguel])).affectedRows).toBe(0);
      expect((await db.query("delete from recorrencias where id = $1", [aluguel])).affectedRows).toBe(0);
    });
    await expect(
      contaFixa(ADMIN_B, { familia: FAMILIA_A, descricao: "invasão", categoria: await categoria(FAMILIA_A, "Moradia"), dia: 1 }),
    ).rejects.toThrow(/row-level security/);
    // Membro comum usa como o admin
    const membro = await como(MEMBRO_A, () => db.query("update recorrencias set valor_centavos = 150000 where id = $1", [aluguel]));
    expect(membro.affectedRows).toBe(1);
    await expect(
      como(ADMIN_A, () => db.query("update recorrencias set familia_id = $1 where id = $2", [FAMILIA_B, aluguel])),
    ).rejects.toThrow(/permission denied/);
    await apagarTudo();
  });

  it("a categoria é da família e do tipo da conta fixa (FK composta)", async () => {
    await expect(
      contaFixa(ADMIN_A, { familia: FAMILIA_A, descricao: "luz", categoria: await categoria(FAMILIA_B, "Contas da casa"), dia: 15 }),
    ).rejects.toThrow(/foreign key/);
    await expect(
      contaFixa(ADMIN_A, { familia: FAMILIA_A, descricao: "salário", categoria: await categoria(FAMILIA_A, "Mercado"), dia: 5, tipo: "receita" }),
    ).rejects.toThrow(/foreign key/);
    for (const dia of [0, 32]) {
      await expect(
        contaFixa(ADMIN_A, { familia: FAMILIA_A, descricao: "luz", categoria: await categoria(FAMILIA_A, "Contas da casa"), dia }),
      ).rejects.toThrow(/check constraint/);
    }
  });

  it("gerar cria o previsto do mês no dia do vencimento, só da própria família, e não repete", async () => {
    const aluguel = await contaFixa(ADMIN_A, {
      familia: FAMILIA_A,
      descricao: "aluguel",
      categoria: await categoria(FAMILIA_A, "Moradia"),
      dia: 10,
      valor: 180_000,
    });
    const salario = await contaFixa(MEMBRO_A, {
      familia: FAMILIA_A,
      descricao: "salário",
      categoria: await categoria(FAMILIA_A, "Salário"),
      dia: 31,
      tipo: "receita",
      valor: 420_000,
    });
    const daOutra = await contaFixa(ADMIN_B, {
      familia: FAMILIA_B,
      descricao: "luz",
      categoria: await categoria(FAMILIA_B, "Contas da casa"),
      dia: 15,
    });

    expect(await gerar(MEMBRO_A)).toBe(2);
    expect(await lancamentosDa(aluguel)).toEqual([
      expect.objectContaining({ status: "previsto", valor: 180_000, descricao: "aluguel", criado_por: MEMBRO_A }),
    ]);
    const [previsto] = await lancamentosDa(aluguel);
    expect(previsto.data).toBe(`${mes.slice(0, 7)}-10`);
    expect((await lancamentosDa(salario))[0]).toMatchObject({ status: "previsto", valor: 420_000 });
    // A família B nem foi tocada
    expect(await lancamentosDa(daOutra)).toEqual([]);

    // De novo, por quem quer que seja da família: nada
    expect(await gerar(ADMIN_A)).toBe(0);
    expect(await gerar(MEMBRO_A)).toBe(0);
    expect(await lancamentosDa(aluguel)).toHaveLength(1);
    await apagarTudo();
  });

  it("o mês vira: a conta fixa que gerou no mês passado gera o previsto do mês novo", async () => {
    const internet = await contaFixa(ADMIN_A, {
      familia: FAMILIA_A,
      descricao: "internet",
      categoria: await categoria(FAMILIA_A, "Contas da casa"),
      dia: 12,
    });
    // Como se o previsto do mês passado já tivesse sido criado (e pago)
    await db.query("update recorrencias set gerada_ate = $1 where id = $2", [mesPassado, internet]);

    expect(await gerar(ADMIN_A)).toBe(1);
    const [previsto] = await lancamentosDa(internet);
    expect(previsto).toMatchObject({ status: "previsto", data: `${mes.slice(0, 7)}-12` });
    const { rows } = await db.query<{ gerada_ate: string }>("select gerada_ate::text from recorrencias where id = $1", [internet]);
    expect(rows[0].gerada_ate).toBe(mes);
    await apagarTudo();
  });

  it("previsto apagado não volta no mesmo mês", async () => {
    const netflix = await contaFixa(ADMIN_A, {
      familia: FAMILIA_A,
      descricao: "netflix",
      categoria: await categoria(FAMILIA_A, "Assinaturas"),
      dia: 7,
    });
    expect(await gerar(ADMIN_A)).toBe(1);
    const [previsto] = await lancamentosDa(netflix);
    await como(MEMBRO_A, () => db.query("delete from lancamentos where id = $1", [previsto.id]));
    expect(await gerar(ADMIN_A)).toBe(0);
    expect(await lancamentosDa(netflix)).toEqual([]);
    await apagarTudo();
  });

  it("mudar a conta fixa muda o previsto que não foi pago; o pago fica como foi pago", async () => {
    const contasDaCasa = await categoria(FAMILIA_A, "Contas da casa");
    const luz = await contaFixa(ADMIN_A, { familia: FAMILIA_A, descricao: "luz", categoria: contasDaCasa, dia: 15, valor: 20_000 });
    const agua = await contaFixa(ADMIN_A, { familia: FAMILIA_A, descricao: "água", categoria: contasDaCasa, dia: 20, valor: 9_000 });
    await gerar(ADMIN_A);
    const [daAgua] = await lancamentosDa(agua);
    // A água foi paga, com o valor real
    await como(MEMBRO_A, () =>
      db.query("update lancamentos set status = 'pago', valor_centavos = 8_734, data = $1 where id = $2", [mes, daAgua.id]),
    );

    await como(MEMBRO_A, () =>
      db.query("update recorrencias set valor_centavos = 23_000, dia = 31, descricao = 'energia' where id in ($1, $2)", [luz, agua]),
    );
    const [daLuz] = await lancamentosDa(luz);
    expect(daLuz).toMatchObject({ status: "previsto", valor: 23_000, descricao: "energia" });
    const { rows } = await db.query<{ fim: string }>(
      "select privado.vencimento($1, 31::smallint)::text as fim",
      [mes],
    );
    expect(daLuz.data).toBe(rows[0].fim);
    expect((await lancamentosDa(agua))[0]).toMatchObject({ status: "pago", valor: 8_734, descricao: "água", data: mes });
    await apagarTudo();
  });

  it("excluir a conta fixa leva os previstos; o que já foi pago fica, sem a conta fixa", async () => {
    const academia = await contaFixa(ADMIN_A, {
      familia: FAMILIA_A,
      descricao: "academia",
      categoria: await categoria(FAMILIA_A, "Saúde"),
      dia: 5,
    });
    await gerar(ADMIN_A);
    const [pago] = await lancamentosDa(academia);
    await db.query("update lancamentos set status = 'pago' where id = $1", [pago.id]);
    // E um previsto ainda aberto (como o de um mês seguinte)
    await db.query("update recorrencias set gerada_ate = $1 where id = $2", [mesPassado, academia]);
    await gerar(ADMIN_A);
    expect((await lancamentosDa(academia)).map((l) => l.status).sort()).toEqual(["pago", "previsto"]);

    const excluiu = await como(MEMBRO_A, () => db.query("delete from recorrencias where id = $1", [academia]));
    expect(excluiu.affectedRows).toBe(1);
    const { rows } = await db.query<{ status: string; recorrencia_id: string | null }>(
      "select status, recorrencia_id from lancamentos where id = $1 or (descricao = 'academia' and status = 'previsto')",
      [pago.id],
    );
    expect(rows).toEqual([{ status: "pago", recorrencia_id: null }]);
    await db.query("delete from lancamentos where id = $1", [pago.id]);
    await apagarTudo();
  });

  it("apagar a família leva tudo junto, com as contas fixas e os previstos", async () => {
    const FAMILIA_C = "f000000c-0000-4000-8000-000000000000";
    await db.query("insert into familias (id, nome) values ($1, 'Família C')", [FAMILIA_C]);
    const { rows } = await db.query<{ id: string }>(
      `insert into recorrencias (familia_id, descricao, valor_centavos, dia, categoria_id)
       select $1, 'aluguel', 100000, 10, id from categorias where familia_id = $1 and nome = 'Moradia'
       returning id`,
      [FAMILIA_C],
    );
    await db.query(
      `insert into lancamentos (familia_id, tipo, valor_centavos, data, descricao, categoria_id, status, recorrencia_id)
       select $1, 'despesa', 100000, current_date, 'aluguel', categoria_id, s, $2
       from recorrencias, unnest(array['pago', 'previsto']) as s where id = $2`,
      [FAMILIA_C, rows[0].id],
    );
    await db.query("delete from familias where id = $1", [FAMILIA_C]);
    for (const tabela of ["recorrencias", "lancamentos", "categorias"]) {
      const { rows: sobrou } = await db.query(`select 1 from ${tabela} where familia_id = $1`, [FAMILIA_C]);
      expect(sobrou, tabela).toEqual([]);
    }
  });

  it("sem login, nem a função de gerar", async () => {
    await expect(como(null, () => db.query("select public.gerar_previstos_do_mes()"))).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("orçamentos", () => {
  /** Define o limite como `usuario`; devolve o id. */
  async function limite(
    usuario: string,
    dados: { familia: string; categoria: string; mes: string; centavos: number | null },
  ): Promise<string> {
    const { rows } = await como(usuario, () =>
      db.query<{ id: string }>(
        `insert into orcamentos (familia_id, categoria_id, mes, limite_centavos)
         values ($1, $2, $3, $4) returning id`,
        [dados.familia, dados.categoria, dados.mes, dados.centavos],
      ),
    );
    return rows[0].id;
  }

  it("cada família vê e mexe só nos próprios limites; todo membro define", async () => {
    const mercado = await categoria(FAMILIA_A, "Mercado");
    const id = await limite(MEMBRO_A, { familia: FAMILIA_A, categoria: mercado, mes: "2026-12-01", centavos: 150_000 });
    await como(ADMIN_B, async () => {
      expect((await db.query("select id from orcamentos")).rows).toEqual([]);
      expect((await db.query("update orcamentos set limite_centavos = 1 where id = $1", [id])).affectedRows).toBe(0);
      expect((await db.query("delete from orcamentos where id = $1", [id])).affectedRows).toBe(0);
    });
    await expect(
      limite(ADMIN_B, { familia: FAMILIA_A, categoria: mercado, mes: "2027-01-01", centavos: 1 }),
    ).rejects.toThrow(/row-level security/);
    const trocou = await como(ADMIN_A, () => db.query("update orcamentos set limite_centavos = 180000 where id = $1", [id]));
    expect(trocou.affectedRows).toBe(1);
    await db.exec("delete from orcamentos");
  });

  it("só categoria de despesa, da própria família (FK composta com o tipo)", async () => {
    await expect(
      limite(ADMIN_A, { familia: FAMILIA_A, categoria: await categoria(FAMILIA_B, "Mercado"), mes: "2026-12-01", centavos: 1_000 }),
    ).rejects.toThrow(/foreign key/);
    await expect(
      limite(ADMIN_A, { familia: FAMILIA_A, categoria: await categoria(FAMILIA_A, "Salário"), mes: "2026-12-01", centavos: 1_000 }),
    ).rejects.toThrow(/foreign key/);
  });

  it("um limite por categoria e mês; o mês é o primeiro dia; valor de 1 centavo a R$ 10 milhões, ou nulo", async () => {
    const lazer = await categoria(FAMILIA_A, "Lazer");
    await limite(ADMIN_A, { familia: FAMILIA_A, categoria: lazer, mes: "2026-12-01", centavos: 40_000 });
    await expect(
      limite(MEMBRO_A, { familia: FAMILIA_A, categoria: lazer, mes: "2026-12-01", centavos: 50_000 }),
    ).rejects.toThrow(/unique|duplicate/);
    await expect(limite(ADMIN_A, { familia: FAMILIA_A, categoria: lazer, mes: "2027-01-15", centavos: 1 })).rejects.toThrow(
      /check constraint/,
    );
    for (const centavos of [0, -100, 1_000_000_001]) {
      await expect(limite(ADMIN_A, { familia: FAMILIA_A, categoria: lazer, mes: "2027-02-01", centavos })).rejects.toThrow(
        /check constraint/,
      );
    }
    // Nulo: de fevereiro em diante, sem limite
    await limite(ADMIN_A, { familia: FAMILIA_A, categoria: lazer, mes: "2027-02-01", centavos: null });
    await db.exec("delete from orcamentos");
  });

  it("o UPDATE só troca o limite: a categoria, o mês, a família e o autor ficam", async () => {
    const id = await limite(ADMIN_A, {
      familia: FAMILIA_A,
      categoria: await categoria(FAMILIA_A, "Transporte"),
      mes: "2026-12-01",
      centavos: 60_000,
    });
    for (const [coluna, valor] of [
      ["categoria_id", await categoria(FAMILIA_A, "Lazer")],
      ["mes", "2027-01-01"],
      ["familia_id", FAMILIA_B],
      ["criado_por", MEMBRO_A],
    ]) {
      await expect(
        como(ADMIN_A, () => db.query(`update orcamentos set ${coluna} = $1 where id = $2`, [valor, id])),
      ).rejects.toThrow(/permission denied/);
    }
    await db.exec("delete from orcamentos");
  });
});

describe("metas de economia", () => {
  async function meta(usuario: string, dados: { familia: string; nome: string; desde?: string }): Promise<string> {
    const { rows } = await como(usuario, () =>
      db.query<{ id: string }>(
        `insert into metas (familia_id, nome, alvo_centavos, por_mes_centavos, desde)
         values ($1, $2, 600000, 50000, coalesce($3::date, privado.mes_de_hoje())) returning id`,
        [dados.familia, dados.nome, dados.desde ?? null],
      ),
    );
    return rows[0].id;
  }

  async function guardar(usuario: string, dados: { familia: string; meta: string; centavos: number }) {
    return como(usuario, () =>
      db.query<{ id: string }>(
        `insert into movimentos_das_metas (familia_id, meta_id, data, valor_centavos)
         values ($1, $2, current_date, $3) returning id`,
        [dados.familia, dados.meta, dados.centavos],
      ),
    );
  }

  it("sem o app dizer, a meta entra no plano no mês de hoje (São Paulo)", async () => {
    const { rows } = await como(ADMIN_A, () =>
      db.query<{ desde: string; hoje: string }>(
        `insert into metas (familia_id, nome, alvo_centavos, por_mes_centavos)
         values ($1, 'viagem', 600000, 50000) returning desde::text, privado.mes_de_hoje()::text as hoje`,
        [FAMILIA_A],
      ),
    );
    expect(rows[0].desde).toBe(rows[0].hoje);
    await expect(meta(ADMIN_A, { familia: FAMILIA_A, nome: "torta", desde: "2026-12-05" })).rejects.toThrow(/check constraint/);
    await db.exec("delete from metas");
  });

  it("cada família vê e mexe só nas próprias metas e no que foi guardado nelas", async () => {
    const viagem = await meta(MEMBRO_A, { familia: FAMILIA_A, nome: "viagem" });
    const { rows } = await guardar(MEMBRO_A, { familia: FAMILIA_A, meta: viagem, centavos: 50_000 });
    await como(ADMIN_B, async () => {
      expect((await db.query("select id from metas")).rows).toEqual([]);
      expect((await db.query("select id from movimentos_das_metas")).rows).toEqual([]);
      expect((await db.query("update metas set alvo_centavos = 1 where id = $1", [viagem])).affectedRows).toBe(0);
      expect((await db.query("delete from movimentos_das_metas where id = $1", [rows[0].id])).affectedRows).toBe(0);
    });
    // Nem guardar na meta dos outros, pela própria família (FK composta) ou pela dela (RLS)
    await expect(guardar(ADMIN_B, { familia: FAMILIA_B, meta: viagem, centavos: 100 })).rejects.toThrow(/foreign key/);
    await expect(guardar(ADMIN_B, { familia: FAMILIA_A, meta: viagem, centavos: 100 })).rejects.toThrow(
      /row-level security/,
    );
    await db.exec("delete from metas");
  });

  it("um nome por família; guardar ou tirar, nunca zero; o movimento não se altera, só se exclui", async () => {
    const reserva = await meta(ADMIN_A, { familia: FAMILIA_A, nome: "reserva" });
    await expect(meta(MEMBRO_A, { familia: FAMILIA_A, nome: "reserva" })).rejects.toThrow(/unique|duplicate/);
    await guardar(ADMIN_A, { familia: FAMILIA_A, meta: reserva, centavos: 30_000 });
    const tirou = await guardar(ADMIN_A, { familia: FAMILIA_A, meta: reserva, centavos: -10_000 });
    await expect(guardar(ADMIN_A, { familia: FAMILIA_A, meta: reserva, centavos: 0 })).rejects.toThrow(/check constraint/);
    await expect(
      como(ADMIN_A, () => db.query("update movimentos_das_metas set valor_centavos = 1 where id = $1", [tirou.rows[0].id])),
    ).rejects.toThrow(/permission denied/);
    const excluiu = await como(MEMBRO_A, () =>
      db.query("delete from movimentos_das_metas where id = $1", [tirou.rows[0].id]),
    );
    expect(excluiu.affectedRows).toBe(1);
    // Da meta, muda o nome, o alvo e o por mês; o "desde", a família e o autor, não
    const mudou = await como(MEMBRO_A, () =>
      db.query("update metas set nome = 'reserva de emergência', alvo_centavos = 2000000, por_mes_centavos = 30000 where id = $1", [reserva]),
    );
    expect(mudou.affectedRows).toBe(1);
    for (const coluna of ["desde", "familia_id", "criado_por"]) {
      await expect(
        como(ADMIN_A, () => db.query(`update metas set ${coluna} = ${coluna} where id = $1`, [reserva])),
      ).rejects.toThrow(/permission denied/);
    }
    await db.exec("delete from metas");
  });

  it("excluir a meta leva o que foi guardado nela; apagar a família leva tudo", async () => {
    const viagem = await meta(ADMIN_A, { familia: FAMILIA_A, nome: "viagem" });
    await guardar(ADMIN_A, { familia: FAMILIA_A, meta: viagem, centavos: 50_000 });
    await como(MEMBRO_A, () => db.query("delete from metas where id = $1", [viagem]));
    expect((await db.query("select 1 from movimentos_das_metas where meta_id = $1", [viagem])).rows).toEqual([]);

    const FAMILIA_D = "f000000d-0000-4000-8000-000000000000";
    await db.query("insert into familias (id, nome) values ($1, 'Família D')", [FAMILIA_D]);
    const { rows } = await db.query<{ id: string }>(
      "insert into metas (familia_id, nome, alvo_centavos, por_mes_centavos) values ($1, 'carro', 1000000, 100000) returning id",
      [FAMILIA_D],
    );
    await db.query(
      "insert into movimentos_das_metas (familia_id, meta_id, data, valor_centavos) values ($1, $2, current_date, 100000)",
      [FAMILIA_D, rows[0].id],
    );
    await db.query(
      `insert into orcamentos (familia_id, categoria_id, mes, limite_centavos)
       select $1, id, '2026-12-01', 100000 from categorias where familia_id = $1 and nome = 'Mercado'`,
      [FAMILIA_D],
    );
    await db.query("delete from familias where id = $1", [FAMILIA_D]);
    for (const tabela of ["orcamentos", "metas", "movimentos_das_metas"]) {
      const { rows: sobrou } = await db.query(`select 1 from ${tabela} where familia_id = $1`, [FAMILIA_D]);
      expect(sobrou, tabela).toEqual([]);
    }
  });
});
