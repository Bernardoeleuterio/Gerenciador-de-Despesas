-- O pedaço do Supabase que as migrações esperam encontrar, para os testes
-- rodarem num Postgres em memória (PGlite), sem Docker:
--   * os papéis anon, authenticated e service_role, e o supabase_auth_admin
--     (com que o Supabase Auth roda, inclusive os hooks);
--   * o schema auth, com auth.users e auth.uid() (igual ao do Supabase);
--   * a publicação supabase_realtime, que o Supabase cria vazia;
--   * os privilégios padrão que o Supabase dá no schema public.
-- O CI também aplica as migrações no Postgres de verdade do Supabase.

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role supabase_auth_admin nologin noinherit;

create schema auth;

create table auth.users (
  id                  uuid primary key,
  email               text unique,
  email_confirmed_at  timestamptz
);

create function auth.uid() returns uuid
language sql stable
as $$
  select nullif(
    coalesce(
      current_setting('request.jwt.claim.sub', true),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ),
    ''
  )::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create publication supabase_realtime;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
