-- =============================================================================
-- Gerenciador de Despesas — tags nos lançamentos (Etapa 16)
--
-- Uma tag junta lançamentos de categorias diferentes: os gastos de uma
-- viagem (#viagem-praia), de uma reforma, de uma festa. Fica no próprio
-- lançamento, como uma lista de textos — sem tabela à parte: a busca é por
-- tag, e não há nada a dizer sobre a tag além do nome dela.
--
-- O formato é o mesmo na tela, na demo e aqui: minúscula, sem acento, letras
-- e números com um hífen entre as partes ("viagem-praia", "natal-2026"), até
-- 40 caracteres; sem repetir, e até dez por lançamento.
-- =============================================================================

-- As tags de um lançamento estão no formato? (O `check` da tabela chama esta
-- função: uma regra só, para cada tag da lista.)
create function privado.tags_validas(p_tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(p_tags) <= 10
    and cardinality(p_tags) = (select count(distinct tag) from unnest(p_tags) as tag)
    and coalesce(
      (
        select bool_and(tag is not null and char_length(tag) <= 40 and tag ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
        from unnest(p_tags) as tag
      ),
      true
    );
$$;

-- Quem grava lançamento precisa poder executá-la, porque o `check` roda com
-- os privilégios de quem grava: o app (authenticated) e a chave secreta
-- (service_role), que só o seed e os testes do CI usam
revoke all on function privado.tags_validas(text[]) from public;
grant execute on function privado.tags_validas(text[]) to authenticated, service_role;

alter table public.lancamentos
  add column tags text[] not null default '{}'
    constraint lancamentos_tags_validas check (privado.tags_validas(tags));

-- As tags se mudam como o resto do lançamento (familia_id e criado_por, não)
grant update (tags) on public.lancamentos to authenticated;
