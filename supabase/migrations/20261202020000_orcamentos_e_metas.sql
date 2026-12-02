-- =============================================================================
-- Gerenciador de Despesas — orçamento por categoria e metas de economia (Etapa 12)
--
-- Orçamento: cada categoria de gasto pode ter um limite por mês. O limite
-- definido num mês vale dele em diante, até o próximo mês em que alguém
-- mudar — então os meses que passaram guardam o limite que tinham. Limite
-- nulo é "deste mês em diante, sem limite".
--
-- Metas de economia (a viagem, a reserva de emergência): quanto se quer
-- juntar, quanto guardar por mês e o que já entrou e saiu de cada uma. O
-- "quanto guardar por mês" é o que a renda com destino separa para a meta.
--
-- Nada de total guardado: o quanto já foi gasto e o quanto já foi guardado
-- saem, na hora, dos lançamentos e dos movimentos.
-- =============================================================================

create table public.orcamentos (
  id               uuid primary key default gen_random_uuid(),
  familia_id       uuid not null references public.familias (id) on delete cascade,
  categoria_id     uuid not null,
  -- Orçamento é de gasto: a chave estrangeira leva o tipo, e só aceita
  -- categoria de despesa
  tipo             text not null default 'despesa' check (tipo = 'despesa'),
  -- O primeiro dia do mês em que o limite começa a valer
  mes              date not null check (extract(day from mes) = 1),
  -- Nulo: deste mês em diante, a categoria fica sem limite
  limite_centavos  bigint check (limite_centavos between 1 and 1000000000),
  criado_por       uuid default auth.uid() references auth.users (id) on delete set null,
  criado_em        timestamptz not null default now(),
  -- Um limite por categoria e mês: definir de novo troca o valor
  unique (familia_id, categoria_id, mes),
  foreign key (categoria_id, familia_id, tipo)
    references public.categorias (id, familia_id, tipo) on delete cascade
);

create index orcamentos_categoria_idx  on public.orcamentos (categoria_id, familia_id, tipo);
create index orcamentos_criado_por_idx on public.orcamentos (criado_por);

create table public.metas (
  id                uuid primary key default gen_random_uuid(),
  familia_id        uuid not null references public.familias (id) on delete cascade,
  nome              text not null check (char_length(nome) between 1 and 60),
  -- Quanto se quer juntar
  alvo_centavos     bigint not null check (alvo_centavos between 1 and 1000000000),
  -- Quanto guardar por mês
  por_mes_centavos  bigint not null check (por_mes_centavos between 1 and 1000000000),
  -- O primeiro dia do mês em que a meta entrou no plano: dele em diante, ela
  -- conta na renda com destino. Sem o app dizer, é o mês de hoje (São Paulo).
  desde             date not null default privado.mes_de_hoje() check (extract(day from desde) = 1),
  criado_por        uuid default auth.uid() references auth.users (id) on delete set null,
  criado_em         timestamptz not null default now(),
  unique (familia_id, nome),
  unique (id, familia_id)
);

create index metas_criado_por_idx on public.metas (criado_por);

create table public.movimentos_das_metas (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null references public.familias (id) on delete cascade,
  meta_id         uuid not null,
  data            date not null,
  -- Positivo: guardou na meta; negativo: tirou dela
  valor_centavos  bigint not null
                  check (valor_centavos <> 0 and valor_centavos between -1000000000 and 1000000000),
  criado_por      uuid default auth.uid() references auth.users (id) on delete set null,
  criado_em       timestamptz not null default now(),
  -- FK composta: o movimento é da mesma família da meta; excluir a meta leva
  -- o que foi guardado nela
  foreign key (meta_id, familia_id)
    references public.metas (id, familia_id) on delete cascade
);

create index movimentos_das_metas_meta_idx       on public.movimentos_das_metas (meta_id, familia_id);
create index movimentos_das_metas_familia_idx    on public.movimentos_das_metas (familia_id, data);
create index movimentos_das_metas_criado_por_idx on public.movimentos_das_metas (criado_por);

-- -----------------------------------------------------------------------------
-- Privilégios e RLS: os mesmos das outras tabelas. Sem login, nada; o UPDATE
-- não troca a família, a categoria, o mês nem o autor. Movimento não se
-- altera: o errado se exclui (é o "desfazer").
-- -----------------------------------------------------------------------------

revoke all on public.orcamentos, public.metas, public.movimentos_das_metas from anon;
revoke truncate, references, trigger
  on public.orcamentos, public.metas, public.movimentos_das_metas from authenticated;
revoke update on public.orcamentos, public.metas, public.movimentos_das_metas from authenticated;
grant update (limite_centavos) on public.orcamentos to authenticated;
grant update (nome, alvo_centavos, por_mes_centavos) on public.metas to authenticated;

alter table public.orcamentos           enable row level security;
alter table public.metas                enable row level security;
alter table public.movimentos_das_metas enable row level security;

-- Como as contas fixas: todo membro planeja, guarda e vê (caixa único)
create policy "membro usa os orçamentos da família"
  on public.orcamentos for all to authenticated
  using (familia_id in (select privado.familias_do_usuario()))
  with check (familia_id in (select privado.familias_do_usuario()));

create policy "membro usa as metas da família"
  on public.metas for all to authenticated
  using (familia_id in (select privado.familias_do_usuario()))
  with check (familia_id in (select privado.familias_do_usuario()));

create policy "membro usa os movimentos das metas da família"
  on public.movimentos_das_metas for all to authenticated
  using (familia_id in (select privado.familias_do_usuario()))
  with check (familia_id in (select privado.familias_do_usuario()));
