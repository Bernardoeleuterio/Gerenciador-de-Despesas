-- =============================================================================
-- Gerenciador de Despesas — parcelas (Etapa 11)
--
-- A compra parcelada vira um lançamento por mês, ligados pelo parcelamento_id
-- (as colunas e o check delas existem desde o schema inicial). Aqui entra a
-- garantia que faltava: numa compra, cada número de parcela aparece uma vez
-- só. O índice também é o caminho do "mudar" e do "excluir a compra inteira",
-- que filtram pelo parcelamento.
-- =============================================================================

create unique index lancamentos_parcela_unica
  on public.lancamentos (parcelamento_id, parcela_num)
  where parcelamento_id is not null;
