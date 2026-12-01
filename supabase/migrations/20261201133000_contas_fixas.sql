-- =============================================================================
-- Gerenciador de Despesas — contas fixas (Etapa 10)
--
-- Conta fixa (recorrência) é o que se repete todo mês: aluguel, luz, internet,
-- uma assinatura — e também o salário. Todo mês, cada uma vira um lançamento
-- "previsto" no dia do vencimento, até alguém marcar como pago (com o valor
-- real, porque a conta de luz nunca vem igual).
--
-- Quem cria os previstos é a primeira abertura do app no mês: a tela chama
-- public.gerar_previstos_do_mes(). Cada conta fixa guarda o último mês em que
-- já gerou o previsto (gerada_ate), então chamar de novo não cria nada, duas
-- pessoas abrindo o app juntas não geram em dobro, e previsto apagado não
-- volta no mesmo mês.
-- =============================================================================

create table public.recorrencias (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null references public.familias (id) on delete cascade,
  tipo            text not null default 'despesa' check (tipo in ('despesa', 'receita')),
  descricao       text not null check (char_length(descricao) between 1 and 120),
  -- o valor esperado; o pago pode ser outro
  valor_centavos  bigint not null check (valor_centavos between 1 and 1000000000),
  -- o dia do vencimento; num mês mais curto (dia 31 em fevereiro), vale o último dia
  dia             smallint not null check (dia between 1 and 31),
  categoria_id    uuid not null,
  conta_id        uuid,
  -- quem costuma pagar (ou receber); nulo é "ninguém em especial"
  pago_por        uuid,
  -- o primeiro dia do último mês em que o previsto já foi gerado
  gerada_ate      date check (extract(day from gerada_ate) = 1),
  criado_por      uuid default auth.uid() references auth.users (id) on delete set null,
  criado_em       timestamptz not null default now(),
  unique (id, familia_id),
  -- as mesmas regras do lançamento: tudo da mesma família, e a categoria do mesmo tipo
  foreign key (categoria_id, familia_id, tipo)
    references public.categorias (id, familia_id, tipo),
  foreign key (conta_id, familia_id)
    references public.contas (id, familia_id) on delete set null (conta_id),
  foreign key (pago_por, familia_id)
    references public.membros (id, familia_id) on delete set null (pago_por)
);

create index recorrencias_familia_idx   on public.recorrencias (familia_id);
create index recorrencias_categoria_idx on public.recorrencias (categoria_id, familia_id, tipo);
create index recorrencias_conta_idx     on public.recorrencias (conta_id, familia_id);
create index recorrencias_pago_por_idx  on public.recorrencias (pago_por, familia_id);
create index recorrencias_criado_por_idx on public.recorrencias (criado_por);

-- O lançamento sabe de que conta fixa veio. Excluir a conta fixa não apaga o
-- que já foi pago: o lançamento fica, sem a conta fixa.
alter table public.lancamentos
  add constraint lancamentos_recorrencia_id_familia_id_fkey
    foreign key (recorrencia_id, familia_id)
    references public.recorrencias (id, familia_id) on delete set null (recorrencia_id);

create index lancamentos_recorrencia_idx on public.lancamentos (recorrencia_id, familia_id);

-- O advisor de desempenho apontava: era a única chave estrangeira sem índice
create index regras_criado_por_idx on public.regras (criado_por);

-- -----------------------------------------------------------------------------
-- Privilégios e RLS: os mesmos das outras tabelas. Sem login, nada; o UPDATE
-- não troca a família nem o autor. gerada_ate entra porque quem gera os
-- previstos é a função abaixo, que roda com os privilégios de quem chama.
-- -----------------------------------------------------------------------------

revoke all on public.recorrencias from anon;
revoke truncate, references, trigger on public.recorrencias from authenticated;
revoke update on public.recorrencias from authenticated;
grant update (tipo, descricao, valor_centavos, dia, categoria_id, conta_id, pago_por, gerada_ate)
  on public.recorrencias to authenticated;

alter table public.recorrencias enable row level security;

-- Como as contas e as categorias: todo membro cria, muda e usa
create policy "membro usa as contas fixas da família"
  on public.recorrencias for all to authenticated
  using (familia_id in (select privado.familias_do_usuario()))
  with check (familia_id in (select privado.familias_do_usuario()));

-- -----------------------------------------------------------------------------
-- As datas
-- -----------------------------------------------------------------------------

-- O dia do vencimento no mês (p_mes é o primeiro dia dele): num mês mais curto
-- que o dia, o último dia do mês
create function privado.vencimento(p_mes date, p_dia smallint)
returns date
language sql
immutable
set search_path = ''
as $$
  select least(p_mes + (p_dia - 1), (p_mes + interval '1 month')::date - 1);
$$;

-- O mês de hoje pelo relógio de São Paulo (o primeiro dia dele): à meia-noite
-- de lá o mês vira, e não às 21h, quando vira em UTC
create function privado.mes_de_hoje()
returns date
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', now() at time zone 'America/Sao_Paulo')::date;
$$;

revoke all on function privado.vencimento(date, smallint) from public;
revoke all on function privado.mes_de_hoje() from public;
grant execute on function privado.vencimento(date, smallint) to authenticated;
grant execute on function privado.mes_de_hoje() to authenticated;

-- -----------------------------------------------------------------------------
-- Os previstos do mês
-- -----------------------------------------------------------------------------

-- Cria o previsto deste mês de cada conta fixa da família que ainda não tem, e
-- devolve quantos criou. Roda com os privilégios de quem chama (security
-- invoker): o RLS deixa ver e marcar só as contas fixas da própria família, e
-- o previsto nasce em nome de quem chamou, como qualquer lançamento.
create function public.gerar_previstos_do_mes()
returns integer
language sql
security invoker
set search_path = ''
as $$
  with mes as (
    select privado.mes_de_hoje() as inicio
  ),
  -- Marca primeiro, cria depois. Quem chega no mesmo instante espera a linha
  -- ser liberada e, aí, a conta fixa já não passa no where: não sai em dobro.
  marcadas as (
    update public.recorrencias r
    set gerada_ate = mes.inicio
    from mes
    where r.gerada_ate is null or r.gerada_ate < mes.inicio
    returning r.id, r.familia_id, r.tipo, r.valor_centavos, r.dia, r.descricao,
      r.categoria_id, r.conta_id, r.pago_por, mes.inicio
  ),
  criados as (
    insert into public.lancamentos
      (familia_id, tipo, valor_centavos, data, descricao, categoria_id, conta_id,
       pago_por, status, recorrencia_id)
    select familia_id, tipo, valor_centavos, privado.vencimento(inicio, dia), descricao,
      categoria_id, conta_id, pago_por, 'previsto', id
    from marcadas
    returning id
  )
  select count(*)::integer from criados;
$$;

revoke all on function public.gerar_previstos_do_mes() from public, anon;
grant execute on function public.gerar_previstos_do_mes() to authenticated;

-- Mudou a conta fixa: o previsto dela que ainda não foi pago, deste mês em
-- diante, muda junto. O que já foi pago fica como foi pago.
create function privado.atualizar_previstos_da_recorrencia()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.lancamentos l
  set tipo = new.tipo,
      valor_centavos = new.valor_centavos,
      descricao = new.descricao,
      categoria_id = new.categoria_id,
      conta_id = new.conta_id,
      pago_por = new.pago_por,
      data = privado.vencimento(date_trunc('month', l.data::timestamp)::date, new.dia)
  where l.recorrencia_id = new.id
    and l.familia_id = new.familia_id
    and l.status = 'previsto'
    and l.data >= privado.mes_de_hoje();
  return null;
end;
$$;

-- Excluiu a conta fixa: os previstos dela saem junto; o que já foi pago fica
-- (a chave estrangeira solta o lançamento da conta fixa)
create function privado.apagar_previstos_da_recorrencia()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.lancamentos
  where recorrencia_id = old.id
    and familia_id = old.familia_id
    and status = 'previsto';
  return old;
end;
$$;

revoke all on function privado.atualizar_previstos_da_recorrencia() from public;
revoke all on function privado.apagar_previstos_da_recorrencia() from public;

create trigger recorrencias_atualizam_previstos
  after update of tipo, descricao, valor_centavos, dia, categoria_id, conta_id, pago_por
  on public.recorrencias
  for each row execute function privado.atualizar_previstos_da_recorrencia();

create trigger recorrencias_apagam_previstos
  before delete on public.recorrencias
  for each row execute function privado.apagar_previstos_da_recorrencia();
