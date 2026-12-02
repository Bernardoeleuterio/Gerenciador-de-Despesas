-- =============================================================================
-- Gerenciador de Despesas — bot no Telegram (Etapa 17)
--
-- Lançar pelo Telegram: "50 ifood" para o bot, ✅ Confirmar, e o gasto entra
-- no app. O caminho:
--
--   1. No app, a pessoa gera um código de 6 dígitos, que vale 10 minutos
--      (telegram_codigos). Quem grava é ela mesma, com o RLS de sempre.
--   2. No Telegram, ela manda "/vincular 123456": o código vira um vínculo
--      entre o usuário do Telegram e o membro (telegram_vinculos). Remetente
--      sem vínculo é ignorado.
--   3. Cada mensagem vira uma prévia (telegram_previas), com os lançamentos
--      prontos. Só o ✅ de quem mandou grava, e grava em nome dela.
--
-- Quem fala com o banco do lado do bot é a rota do webhook, no servidor, com
-- a chave secreta (service_role) — não há sessão de ninguém no webhook. Ela só
-- chama as funções bot_* daqui, que só a service_role executa: cada uma parte
-- do usuário do Telegram e chega na família pelo vínculo, nunca por um id que
-- venha de fora. As tabelas de prévias e de limites nem existem para o app.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- O membro de quem está logado
-- -----------------------------------------------------------------------------

-- Os membros (um por família) de quem está logado. security definer pelo
-- mesmo motivo de familias_do_usuario(): a policy não passa pelo RLS de membros.
create function privado.membros_do_usuario()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
  from public.membros m
  where m.user_id = (select auth.uid());
$$;

revoke all on function privado.membros_do_usuario() from public;
grant execute on function privado.membros_do_usuario() to authenticated;

-- Seis dígitos sorteados: os 8 primeiros caracteres de um UUID v4 são
-- aleatórios de verdade (o gen_random_uuid usa o gerador forte do Postgres)
create function privado.novo_codigo_telegram()
returns text
language sql
volatile
set search_path = ''
as $$
  select lpad(
    ((('x' || left(gen_random_uuid()::text, 8))::bit(32)::bigint) % 1000000)::text,
    6,
    '0'
  );
$$;

revoke all on function privado.novo_codigo_telegram() from public;
grant execute on function privado.novo_codigo_telegram() to authenticated;

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------

-- O código para ligar o Telegram: um por membro (gerar de novo troca), que
-- vale 10 minutos. O app só diz de quem é: o código e a validade vêm do banco.
create table public.telegram_codigos (
  membro_id   uuid primary key,
  familia_id  uuid not null references public.familias (id) on delete cascade,
  -- Único entre todas as famílias: é ele que diz de quem é o vínculo
  codigo      text not null unique default privado.novo_codigo_telegram()
              check (codigo ~ '^[0-9]{6}$'),
  expira_em   timestamptz not null default now() + interval '10 minutes',
  criado_em   timestamptz not null default now(),
  check (expira_em <= criado_em + interval '10 minutes'),
  foreign key (membro_id, familia_id)
    references public.membros (id, familia_id) on delete cascade
);

create index telegram_codigos_membro_idx  on public.telegram_codigos (membro_id, familia_id);
create index telegram_codigos_familia_idx on public.telegram_codigos (familia_id);

-- O usuário do Telegram ligado a um membro. Um usuário do Telegram fala por
-- um membro só; um membro pode ligar mais de um Telegram (o celular novo).
create table public.telegram_vinculos (
  id           uuid primary key default gen_random_uuid(),
  familia_id   uuid not null references public.familias (id) on delete cascade,
  membro_id    uuid not null,
  -- O id do usuário no Telegram (from.id): o mesmo no privado e nos grupos
  telegram_id  bigint not null unique,
  -- Como a pessoa aparece no Telegram, para a tela mostrar quem está ligado
  nome         text not null check (char_length(nome) between 1 and 64),
  criado_em    timestamptz not null default now(),
  unique (telegram_id, membro_id, familia_id),
  foreign key (membro_id, familia_id)
    references public.membros (id, familia_id) on delete cascade
);

create index telegram_vinculos_membro_idx  on public.telegram_vinculos (membro_id, familia_id);
create index telegram_vinculos_familia_idx on public.telegram_vinculos (familia_id);

-- A prévia que o bot mostrou, esperando o ✅: os lançamentos prontos (um, ou
-- as parcelas de uma compra), com as colunas do lançamento. Vale um dia. Sai
-- junto com o vínculo: desligar o Telegram leva o que estava esperando.
create table public.telegram_previas (
  id           uuid primary key default gen_random_uuid(),
  familia_id   uuid not null references public.familias (id) on delete cascade,
  membro_id    uuid not null,
  telegram_id  bigint not null,
  lancamentos  jsonb not null
               check (jsonb_typeof(lancamentos) = 'array' and jsonb_array_length(lancamentos) between 1 and 48),
  criado_em    timestamptz not null default now(),
  foreign key (telegram_id, membro_id, familia_id)
    references public.telegram_vinculos (telegram_id, membro_id, familia_id) on delete cascade
);

create index telegram_previas_vinculo_idx on public.telegram_previas (telegram_id, membro_id, familia_id);
create index telegram_previas_familia_idx on public.telegram_previas (familia_id);
create index telegram_previas_criado_idx  on public.telegram_previas (criado_em);

-- O rate limit do bot: quantas mensagens cada chave (o chat, a pessoa) mandou
-- na janela de agora. Não é de família nenhuma: só o bot lê e grava.
create table public.telegram_limites (
  chave          text primary key check (char_length(chave) between 1 and 80),
  janela_inicio  timestamptz not null,
  contagem       integer not null check (contagem >= 1)
);

-- -----------------------------------------------------------------------------
-- Privilégios e RLS
-- -----------------------------------------------------------------------------

revoke all on
  public.telegram_codigos, public.telegram_vinculos, public.telegram_previas, public.telegram_limites
from anon, authenticated;

-- Código: cada um gera (o insert diz só de quem é), vê e apaga o seu
grant select, delete on public.telegram_codigos to authenticated;
grant insert (membro_id, familia_id) on public.telegram_codigos to authenticated;

-- Vínculo: a família vê quem está ligado; nasce só pelo bot. O id do Telegram
-- fica de fora do que o app lê.
grant select (id, familia_id, membro_id, nome, criado_em) on public.telegram_vinculos to authenticated;
grant delete on public.telegram_vinculos to authenticated;

alter table public.telegram_codigos  enable row level security;
alter table public.telegram_vinculos enable row level security;
alter table public.telegram_previas  enable row level security;
alter table public.telegram_limites  enable row level security;

create policy "membro vê o próprio código"
  on public.telegram_codigos for select to authenticated
  using (membro_id in (select privado.membros_do_usuario()));

create policy "membro gera o próprio código"
  on public.telegram_codigos for insert to authenticated
  with check (
    membro_id in (select privado.membros_do_usuario())
    and familia_id in (select privado.familias_do_usuario())
  );

create policy "membro apaga o próprio código"
  on public.telegram_codigos for delete to authenticated
  using (membro_id in (select privado.membros_do_usuario()));

create policy "membro vê quem está ligado no Telegram"
  on public.telegram_vinculos for select to authenticated
  using (familia_id in (select privado.familias_do_usuario()));

-- Cada um desliga o seu; o admin, qualquer um da família
create policy "membro desliga o próprio Telegram; admin, qualquer um"
  on public.telegram_vinculos for delete to authenticated
  using (
    membro_id in (select privado.membros_do_usuario())
    or familia_id in (select privado.familias_onde_sou_admin())
  );

-- telegram_previas e telegram_limites: RLS ligado e nenhuma policy. O app não
-- alcança; só a service_role (que passa por cima do RLS), pelas funções abaixo.

-- -----------------------------------------------------------------------------
-- As funções do bot: só a service_role executa
--
-- security invoker: rodam como a service_role, que é quem chama. Toda função
-- começa pelo usuário do Telegram e chega na família pelo vínculo.
-- -----------------------------------------------------------------------------

-- Conta mais uma mensagem da chave e diz se ainda cabe no limite da janela.
-- Janela fixa: passou o tempo, recomeça do 1.
create function public.bot_permitir(p_chave text, p_limite integer, p_janela_segundos integer)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  insert into public.telegram_limites as l (chave, janela_inicio, contagem)
  values (p_chave, now(), 1)
  on conflict (chave) do update set
    janela_inicio = case
      when l.janela_inicio <= now() - make_interval(secs => p_janela_segundos) then now()
      else l.janela_inicio
    end,
    contagem = case
      when l.janela_inicio <= now() - make_interval(secs => p_janela_segundos) then 1
      else l.contagem + 1
    end
  returning contagem <= p_limite;
$$;

-- "/vincular 123456": o código que ainda vale vira o vínculo, e some (vale
-- uma vez só). Devolve o apelido do membro, ou nulo se o código não vale. O
-- Telegram que já estava ligado a outro membro passa para este.
create function public.bot_vincular(p_telegram_id bigint, p_nome text, p_codigo text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_membro uuid;
  v_familia uuid;
begin
  delete from public.telegram_codigos c
  where c.codigo = p_codigo and c.expira_em > now()
  returning c.membro_id, c.familia_id into v_membro, v_familia;
  if v_membro is null then
    return null;
  end if;

  delete from public.telegram_vinculos v where v.telegram_id = p_telegram_id;
  insert into public.telegram_vinculos (familia_id, membro_id, telegram_id, nome)
  values (
    v_familia,
    v_membro,
    p_telegram_id,
    coalesce(nullif(btrim(left(p_nome, 64)), ''), 'Telegram')
  );

  return (select m.apelido from public.membros m where m.id = v_membro);
end;
$$;

-- Quem é o usuário do Telegram no app, e o que o parser precisa saber da
-- família dele: as categorias, as contas e as regras. Nulo se não tem vínculo.
create function public.bot_contexto(p_telegram_id bigint)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'membroId', v.membro_id,
    'apelido', m.apelido,
    'categorias', (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'tipo', c.tipo) order by c.nome), '[]')
      from public.categorias c
      where c.familia_id = v.familia_id
    ),
    'contas', (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'tipo', c.tipo) order by c.nome), '[]')
      from public.contas c
      where c.familia_id = v.familia_id
    ),
    'regras', (
      select coalesce(jsonb_agg(jsonb_build_object('termo', r.termo, 'categoriaId', r.categoria_id) order by r.termo), '[]')
      from public.regras r
      where r.familia_id = v.familia_id
    )
  )
  from public.telegram_vinculos v
  join public.membros m on m.id = v.membro_id and m.familia_id = v.familia_id
  where v.telegram_id = p_telegram_id;
$$;

-- Guarda a prévia do usuário do Telegram e devolve o id dela (nulo se ele não
-- tem vínculo). De carona, apaga as prévias de todo mundo que já venceram.
create function public.bot_guardar_previa(p_telegram_id bigint, p_lancamentos jsonb)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  with vencidas as (
    delete from public.telegram_previas p
    where p.criado_em < now() - interval '1 day'
  )
  insert into public.telegram_previas (familia_id, membro_id, telegram_id, lancamentos)
  select v.familia_id, v.membro_id, v.telegram_id, p_lancamentos
  from public.telegram_vinculos v
  where v.telegram_id = p_telegram_id
  returning id;
$$;

-- O ✅: grava os lançamentos da prévia, em nome de quem a mandou, e a prévia
-- some. Devolve quantos gravou: 0 se a prévia não existe, venceu ou não é
-- desse usuário do Telegram. Tudo num comando só: se o banco recusar um
-- lançamento (a categoria de outra família, um valor fora da faixa), nada é
-- gravado e a prévia fica.
create function public.bot_confirmar(p_telegram_id bigint, p_previa_id uuid)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with previa as (
    delete from public.telegram_previas p
    where p.id = p_previa_id
      and p.telegram_id = p_telegram_id
      and p.criado_em > now() - interval '1 day'
    returning p.familia_id, p.membro_id, p.lancamentos
  ),
  criados as (
    insert into public.lancamentos
      (familia_id, tipo, valor_centavos, data, descricao, categoria_id, conta_id, pago_por,
       criado_por, tags, parcelamento_id, parcela_num, parcela_total)
    select previa.familia_id, l.tipo, l.valor_centavos, l.data, l.descricao, l.categoria_id, l.conta_id,
      l.pago_por, m.user_id, coalesce(l.tags, '{}'), l.parcelamento_id, l.parcela_num, l.parcela_total
    from previa
    join public.membros m on m.id = previa.membro_id and m.familia_id = previa.familia_id
    cross join lateral jsonb_to_recordset(previa.lancamentos) as l(
      tipo text, valor_centavos bigint, data date, descricao text, categoria_id uuid, conta_id uuid,
      pago_por uuid, tags text[], parcelamento_id uuid, parcela_num smallint, parcela_total smallint
    )
    returning 1
  )
  select count(*)::integer from criados;
$$;

-- O ✏️: a prévia some sem gravar nada. Diz se havia prévia para descartar.
create function public.bot_descartar(p_telegram_id bigint, p_previa_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with descartada as (
    delete from public.telegram_previas p
    where p.id = p_previa_id and p.telegram_id = p_telegram_id
    returning 1
  )
  select exists (select 1 from descartada);
$$;

-- O Supabase dá execute em toda função nova do public para anon, authenticated
-- e service_role: tira de todos, e devolve só à service_role (a rota do bot).
revoke all on function public.bot_permitir(text, integer, integer) from public, anon, authenticated;
revoke all on function public.bot_vincular(bigint, text, text) from public, anon, authenticated;
revoke all on function public.bot_contexto(bigint) from public, anon, authenticated;
revoke all on function public.bot_guardar_previa(bigint, jsonb) from public, anon, authenticated;
revoke all on function public.bot_confirmar(bigint, uuid) from public, anon, authenticated;
revoke all on function public.bot_descartar(bigint, uuid) from public, anon, authenticated;
grant execute on function public.bot_permitir(text, integer, integer) to service_role;
grant execute on function public.bot_vincular(bigint, text, text) to service_role;
grant execute on function public.bot_contexto(bigint) to service_role;
grant execute on function public.bot_guardar_previa(bigint, jsonb) to service_role;
grant execute on function public.bot_confirmar(bigint, uuid) to service_role;
grant execute on function public.bot_descartar(bigint, uuid) to service_role;

-- O default do código roda com os privilégios de quem grava: a service_role
-- também, para os testes do CI e para o seed, se um dia precisarem
grant execute on function privado.novo_codigo_telegram() to service_role;
