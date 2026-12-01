-- =============================================================================
-- Gerenciador de Despesas — receitas e saldo (Etapa 9)
--
-- 1. Toda família ganha as categorias de receita: Salário, Renda extra e
--    Outras receitas. As famílias novas já nascem com elas (o trigger), e as
--    que já existem ganham agora.
-- 2. Receita só vai para categoria de receita, e despesa para categoria de
--    despesa: a chave estrangeira do lançamento passa a incluir o tipo. Assim
--    o "gasto por categoria" nunca mostra um salário, e uma categoria com
--    lançamentos não troca de tipo por baixo deles.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- As categorias padrão, agora com as de receita (a lista é a mesma de
-- src/lib/dados/categorias-padrao.ts; um teste do banco compara as duas).
-- O "create or replace" mantém o dono e os privilégios da função.
-- -----------------------------------------------------------------------------

create or replace function privado.criar_categorias_padrao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.categorias (familia_id, nome, icone, tipo) values
    (new.id, 'Mercado', '🛒', 'despesa'),
    (new.id, 'Delivery e restaurantes', '🍔', 'despesa'),
    (new.id, 'Transporte', '🚗', 'despesa'),
    (new.id, 'Moradia', '🏠', 'despesa'),
    (new.id, 'Contas da casa', '💡', 'despesa'),
    (new.id, 'Saúde', '💊', 'despesa'),
    (new.id, 'Educação', '📚', 'despesa'),
    (new.id, 'Lazer', '🎬', 'despesa'),
    (new.id, 'Assinaturas', '📺', 'despesa'),
    (new.id, 'Pets', '🐾', 'despesa'),
    (new.id, 'Compras e cuidados', '🛍️', 'despesa'),
    (new.id, 'Outros', '📦', 'despesa'),
    (new.id, 'Salário', '💰', 'receita'),
    (new.id, 'Renda extra', '💼', 'receita'),
    (new.id, 'Outras receitas', '💵', 'receita');
  return new;
end;
$$;

-- As famílias que já existem. Se uma delas já tem uma categoria com o mesmo
-- nome, fica a dela.
insert into public.categorias (familia_id, nome, icone, tipo)
select familias.id, nova.nome, nova.icone, 'receita'
from public.familias
cross join (values
  ('Salário', '💰'),
  ('Renda extra', '💼'),
  ('Outras receitas', '💵')
) as nova (nome, icone)
on conflict (familia_id, nome) do nothing;

-- -----------------------------------------------------------------------------
-- O lançamento aponta para uma categoria da mesma família e do mesmo tipo
-- -----------------------------------------------------------------------------

alter table public.categorias
  add constraint categorias_id_familia_id_tipo_key unique (id, familia_id, tipo);

alter table public.lancamentos
  drop constraint lancamentos_categoria_id_familia_id_fkey,
  add constraint lancamentos_categoria_id_familia_id_tipo_fkey
    foreign key (categoria_id, familia_id, tipo)
    references public.categorias (id, familia_id, tipo);

-- O índice da chave estrangeira acompanha as três colunas
drop index public.lancamentos_categoria_idx;
create index lancamentos_categoria_idx on public.lancamentos (categoria_id, familia_id, tipo);
