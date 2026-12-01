/**
 * As categorias com que toda família nasce: as 12 de despesa decididas na
 * Etapa 1 e as 3 de receita da Etapa 9.
 *
 * No banco, quem cria é um trigger da migração; na demo, é esta lista. Um teste
 * do banco compara as duas, para que não se separem.
 */
export const CATEGORIAS_PADRAO = [
  { nome: "Mercado", icone: "🛒", tipo: "despesa" },
  { nome: "Delivery e restaurantes", icone: "🍔", tipo: "despesa" },
  { nome: "Transporte", icone: "🚗", tipo: "despesa" },
  { nome: "Moradia", icone: "🏠", tipo: "despesa" },
  { nome: "Contas da casa", icone: "💡", tipo: "despesa" },
  { nome: "Saúde", icone: "💊", tipo: "despesa" },
  { nome: "Educação", icone: "📚", tipo: "despesa" },
  { nome: "Lazer", icone: "🎬", tipo: "despesa" },
  { nome: "Assinaturas", icone: "📺", tipo: "despesa" },
  { nome: "Pets", icone: "🐾", tipo: "despesa" },
  { nome: "Compras e cuidados", icone: "🛍️", tipo: "despesa" },
  { nome: "Outros", icone: "📦", tipo: "despesa" },
  { nome: "Salário", icone: "💰", tipo: "receita" },
  { nome: "Renda extra", icone: "💼", tipo: "receita" },
  { nome: "Outras receitas", icone: "💵", tipo: "receita" },
] as const;

/**
 * Quando nada no texto aponta a categoria, a tela sugere esta, com "?". O nome
 * é único na família, então a de receita não pode se chamar "Outros".
 */
export const CATEGORIA_QUANDO_NADA_CASA = {
  despesa: "Outros",
  receita: "Outras receitas",
} as const;
