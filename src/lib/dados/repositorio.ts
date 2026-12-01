/**
 * O que as telas sabem sobre os dados — e só isso.
 *
 * Existem duas implementações: RepositorioSupabase (versão da família, dados
 * reais) e RepositorioDemo (versão do portfólio, dados fictícios no navegador).
 * Nenhuma tela importa o Supabase direto; a mesma suíte de testes de contrato
 * roda contra as duas, para que se comportem igual.
 */

export type TipoLancamento = "despesa" | "receita";
export type StatusLancamento = "previsto" | "pago";
export type Papel = "admin" | "membro";
export type TipoConta = "conta" | "cartao" | "dinheiro";

export interface Familia {
  id: string;
  nome: string;
}

export interface Membro {
  id: string;
  apelido: string;
  papel: Papel;
}

export interface Categoria {
  id: string;
  nome: string;
  icone: string | null;
  tipo: TipoLancamento;
}

export interface Conta {
  id: string;
  nome: string;
  tipo: TipoConta;
  donoId: string | null;
  diaFechamento: number | null;
  diaVencimento: number | null;
}

export interface Lancamento {
  id: string;
  tipo: TipoLancamento;
  /** Centavos inteiros, sempre positivos: quem diz se entrou ou saiu é o `tipo`. */
  valorCentavos: number;
  /** O dia do gasto, `AAAA-MM-DD`, sem fuso. No previsto, o dia do vencimento. */
  data: string;
  descricao: string;
  categoriaId: string;
  contaId: string | null;
  /** O membro que pagou; nulo se ninguém foi indicado. */
  pagoPor: string | null;
  /** "previsto": uma conta fixa que ainda não foi paga (fica fora do gasto e do saldo). */
  status: StatusLancamento;
}

export interface NovoLancamento {
  tipo: TipoLancamento;
  valorCentavos: number;
  data: string;
  descricao: string;
  categoriaId: string;
  contaId?: string | null;
  /** Sem `pagoPor`, quem pagou é quem lançou. */
  pagoPor?: string | null;
  /** Sem `status`, o lançamento já nasce pago. */
  status?: StatusLancamento;
}

export type AlteracaoLancamento = Partial<NovoLancamento>;

/**
 * Uma conta fixa: o que se repete todo mês (aluguel, luz, uma assinatura, o
 * salário). Todo mês, ela vira um lançamento previsto no dia do vencimento.
 */
export interface Recorrencia {
  id: string;
  tipo: TipoLancamento;
  descricao: string;
  /** O valor esperado; o que se paga de verdade pode ser outro. */
  valorCentavos: number;
  /** O dia do vencimento, de 1 a 31; num mês mais curto, vale o último dia. */
  dia: number;
  categoriaId: string;
  contaId: string | null;
  /** Quem costuma pagar (ou receber); nulo é "ninguém em especial". */
  pagoPor: string | null;
}

export interface NovaRecorrencia {
  tipo: TipoLancamento;
  descricao: string;
  valorCentavos: number;
  dia: number;
  categoriaId: string;
  contaId?: string | null;
  pagoPor?: string | null;
}

export type AlteracaoRecorrencia = Partial<NovaRecorrencia>;

/** Uma regra que a família ensinou: quando o texto tem o termo, a categoria é esta. */
export interface Regra {
  id: string;
  /** Minúsculo, sem acento e sem espaço sobrando: "ifood", "seu ze". */
  termo: string;
  categoriaId: string;
}

/** Um convite que ainda não virou membro. */
export interface Convite {
  id: string;
  /** Sempre minúsculo e sem espaços nas pontas. */
  email: string;
  /** Como a pessoa vai aparecer quando entrar. */
  apelido: string;
  papel: Papel;
}

export interface NovoConvite {
  email: string;
  apelido: string;
  /** Sem `papel`, a pessoa entra como membro. */
  papel?: Papel;
}

export interface Repositorio {
  familia(): Promise<Familia>;
  /** O membro que está usando o app. */
  euMesmo(): Promise<Membro>;
  /** Ordem alfabética por apelido. */
  membros(): Promise<Membro[]>;
  /** Ordem alfabética por nome. */
  categorias(): Promise<Categoria[]>;
  /** Ordem alfabética por nome. */
  contas(): Promise<Conta[]>;
  /** `mes` no formato `AAAA-MM`; do lançamento mais recente para o mais antigo. */
  lancamentosDoMes(mes: string): Promise<Lancamento[]>;
  criarLancamento(novo: NovoLancamento): Promise<Lancamento>;
  alterarLancamento(id: string, mudancas: AlteracaoLancamento): Promise<Lancamento>;
  excluirLancamento(id: string): Promise<void>;
  /** Convites pendentes, por apelido. Só o admin vê; para os outros, lista vazia. */
  convites(): Promise<Convite[]>;
  /** Só o admin. Se a pessoa já tem conta com esse e-mail, entra na hora. */
  convidar(novo: NovoConvite): Promise<Convite>;
  /** Só o admin. */
  cancelarConvite(id: string): Promise<void>;
  /** Só o admin, e nunca a si mesmo. Os lançamentos ficam, sem "quem pagou". */
  removerMembro(id: string): Promise<void>;
  /** As regras de categoria da família, por termo. */
  regras(): Promise<Regra[]>;
  /** Ensina a regra do termo — ou troca a categoria, se ela já existe. */
  salvarRegra(termo: string, categoriaId: string): Promise<Regra>;
  /** As contas fixas da família, pelo dia do vencimento. */
  recorrencias(): Promise<Recorrencia[]>;
  /** O previsto do mês não nasce aqui: nasce no próximo `gerarPrevistos()`. */
  criarRecorrencia(nova: NovaRecorrencia): Promise<Recorrencia>;
  /** O previsto dela que ainda não foi pago, deste mês em diante, muda junto. */
  alterarRecorrencia(id: string, mudancas: AlteracaoRecorrencia): Promise<Recorrencia>;
  /** Os previstos dela saem junto; o que já foi pago fica. */
  excluirRecorrencia(id: string): Promise<void>;
  /**
   * Cria o previsto deste mês (pelo relógio de São Paulo) de cada conta fixa
   * que ainda não tem — a tela chama ao abrir. Chamar de novo não cria nada,
   * e previsto apagado não volta no mesmo mês. Devolve quantos criou.
   */
  gerarPrevistos(): Promise<number>;
  /**
   * Avisa quando os lançamentos da família podem ter mudado em outro lugar (o
   * celular de outra pessoa, outra aba). O aviso não traz o que mudou: quem
   * recebe busca de novo o que está mostrando. Devolve a função que para.
   */
  observarLancamentos(aoMudar: () => void): () => void;
}

export type CodigoErro = "invalido" | "nao_encontrado" | "sem_permissao" | "indisponivel";

/** Todo erro que sai de um repositório tem um código que a tela sabe tratar. */
export class ErroRepositorio extends Error {
  readonly codigo: CodigoErro;

  constructor(codigo: CodigoErro, mensagem: string, opcoes?: { cause?: unknown }) {
    super(mensagem, opcoes);
    this.name = "ErroRepositorio";
    this.codigo = codigo;
  }
}

/** Ordena por um texto, em português (acento e caixa não atrapalham a ordem). */
export function ordenarPor<T>(itens: T[], texto: (item: T) => string): T[] {
  return [...itens].sort((a, b) => texto(a).localeCompare(texto(b), "pt-BR"));
}

/** As contas fixas pelo dia do vencimento; no mesmo dia, pela descrição (e pelo id, para não variar). */
export function ordenarRecorrencias(itens: Recorrencia[]): Recorrencia[] {
  return [...itens].sort(
    (a, b) => a.dia - b.dia || a.descricao.localeCompare(b.descricao, "pt-BR") || a.id.localeCompare(b.id),
  );
}
