-- =============================================================================
-- Gerenciador de Despesas — tempo real (Etapa 7)
--
-- O que uma pessoa lança, a outra vê sem recarregar. O Supabase Realtime
-- transmite as mudanças das tabelas que estão na publicação supabase_realtime,
-- e só os lançamentos entram nela.
--
-- Antes de entregar uma inclusão ou alteração, o Realtime confere o RLS de
-- quem está ouvindo: ninguém recebe lançamento de outra família. A exclusão
-- chega só com o id (a replica identity fica a padrão, a chave primária), sem
-- nenhum dado do lançamento.
-- =============================================================================

alter publication supabase_realtime add table public.lancamentos;
