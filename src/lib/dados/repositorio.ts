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
  /** Quem usa a conta ou carrega o cartão; nulo é "da casa". */
  donoId: string | null;
  /** Só no cartão: o dia em que a fatura fecha e o dia em que vence. */
  diaFechamento: number | null;
  diaVencimento: number | null;
}

export interface NovaConta {
  nome: string;
  tipo: TipoConta;
  donoId?: string | null;
  /** Obrigatórios no cartão; nas outras contas, não existem. */
  diaFechamento?: number | null;
  diaVencimento?: number | null;
}

export type AlteracaoConta = Partial<NovaConta>;

/** A parcela de uma compra parcelada: "3 de 10". */
export interface Parcela {
  /** O mesmo em todas as parcelas da compra. */
  parcelamentoId: string;
  numero: number;
  /** Quantas parcelas a compra tem. */
  total: number;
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
  /** Numa compra parcelada, qual parcela é esta; no resto, nulo. */
  parcela: Parcela | null;
  /** As tags, sem o "#": "viagem-praia". Juntam lançamentos de categorias diferentes. */
  tags: string[];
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
  /** Sem `tags`, nenhuma. O repositório guarda normalizadas ("#Viagem Praia" → "viagem-praia") e sem repetir. */
  tags?: string[];
}

export type AlteracaoLancamento = Partial<NovoLancamento>;

/** O que muda junto em todas as parcelas de uma compra. O valor e o dia são de cada parcela. */
export type AlteracaoDasParcelas = Pick<AlteracaoLancamento, "descricao" | "categoriaId" | "contaId" | "pagoPor" | "tags">;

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

/**
 * O limite de uma categoria de gasto, definido num mês: vale dele em diante,
 * até o próximo mês em que alguém mudar. Quem diz o limite de um mês qualquer
 * é `limiteNoMes()`, em `@/lib/orcamento`.
 */
export interface Orcamento {
  id: string;
  categoriaId: string;
  /** O mês em que o limite começa a valer, `AAAA-MM`. */
  mes: string;
  /** Nulo: deste mês em diante, a categoria fica sem limite. */
  limiteCentavos: number | null;
}

/** Uma meta de economia: a viagem, a reserva de emergência. */
export interface Meta {
  id: string;
  nome: string;
  /** Quanto se quer juntar. */
  alvoCentavos: number;
  /** Quanto guardar por mês: é o que a renda com destino separa para ela. */
  porMesCentavos: number;
  /** O mês em que a meta entrou no plano, `AAAA-MM`: dele em diante, conta na renda com destino. */
  desde: string;
}

export interface NovaMeta {
  nome: string;
  alvoCentavos: number;
  porMesCentavos: number;
  /** Sem `desde`, a meta entra no plano no mês de hoje. */
  desde?: string;
}

/** O mês em que a meta entrou no plano não muda. */
export type AlteracaoMeta = Partial<Omit<NovaMeta, "desde">>;

/** Dinheiro que entrou numa meta (ou saiu dela). O quanto já foi guardado é a soma. */
export interface MovimentoDaMeta {
  id: string;
  metaId: string;
  /** `AAAA-MM-DD`. */
  data: string;
  /** Positivo: guardou na meta; negativo: tirou dela. Nunca zero. */
  valorCentavos: number;
}

export type NovoMovimento = Omit<MovimentoDaMeta, "id">;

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

/** O código que liga o Telegram de alguém ao membro: `/vincular 123456` no bot. */
export interface CodigoTelegram {
  /** Seis dígitos. */
  codigo: string;
  /** Até quando vale (ISO 8601, com fuso): dez minutos depois de gerado. */
  expiraEm: string;
}

/** Um Telegram ligado a um membro da família: o que ele mandar ao bot vira lançamento dele. */
export interface VinculoTelegram {
  id: string;
  membroId: string;
  /** Como a pessoa aparece no Telegram. */
  nome: string;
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
  /** Só o que faz sentido para a conta: o cartão com os dois dias; as outras, sem. */
  criarConta(nova: NovaConta): Promise<Conta>;
  alterarConta(id: string, mudancas: AlteracaoConta): Promise<Conta>;
  /** Os lançamentos e as contas fixas da conta ficam, sem conta. */
  excluirConta(id: string): Promise<void>;
  /** `mes` no formato `AAAA-MM`; do lançamento mais recente para o mais antigo. */
  lancamentosDoMes(mes: string): Promise<Lancamento[]>;
  /** Do dia `inicio` ao dia `fim` (`AAAA-MM-DD`), os dois inclusive; do mais recente para o mais antigo. */
  lancamentosEntre(inicio: string, fim: string): Promise<Lancamento[]>;
  criarLancamento(novo: NovoLancamento): Promise<Lancamento>;
  alterarLancamento(id: string, mudancas: AlteracaoLancamento): Promise<Lancamento>;
  excluirLancamento(id: string): Promise<void>;
  /**
   * Uma compra parcelada: as parcelas na ordem (a primeira é a parcela 1), de
   * 2 a 48. Todas ganham o mesmo parcelamento; volta na mesma ordem.
   */
  criarParcelas(parcelas: NovoLancamento[]): Promise<Lancamento[]>;
  /** Muda a descrição, a categoria, a conta ou quem pagou em todas as parcelas da compra. */
  alterarParcelas(parcelamentoId: string, mudancas: AlteracaoDasParcelas): Promise<Lancamento[]>;
  /** Exclui a compra inteira e devolve as parcelas que saíram, na ordem (para o "desfazer"). */
  excluirParcelas(parcelamentoId: string): Promise<Lancamento[]>;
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
  /** Os limites de todas as categorias, de todos os meses: pelo mês, do mais antigo ao mais novo. */
  orcamentos(): Promise<Orcamento[]>;
  /**
   * O limite da categoria (de gasto) do mês `AAAA-MM` em diante, até o próximo
   * mês que já tem outro; nulo tira o limite. No mesmo mês, troca o que havia.
   */
  definirOrcamento(categoriaId: string, mes: string, limiteCentavos: number | null): Promise<Orcamento>;
  /** Tira o que foi definido naquele mês: ele volta a seguir o limite de antes (é o "desfazer"). */
  excluirOrcamento(id: string): Promise<void>;
  /** As metas de economia da família, por nome. */
  metas(): Promise<Meta[]>;
  criarMeta(nova: NovaMeta): Promise<Meta>;
  alterarMeta(id: string, mudancas: AlteracaoMeta): Promise<Meta>;
  /** O que foi guardado nela sai junto. */
  excluirMeta(id: string): Promise<void>;
  /** O que entrou e saiu das metas: do mais recente para o mais antigo; no mesmo dia, o último primeiro. */
  movimentosDasMetas(): Promise<MovimentoDaMeta[]>;
  /** Guarda dinheiro na meta (valor positivo) ou tira dela (negativo). */
  movimentarMeta(novo: NovoMovimento): Promise<MovimentoDaMeta>;
  /** Desfaz um movimento. */
  excluirMovimento(id: string): Promise<void>;
  /**
   * Um código novo para ligar o Telegram de quem usa o app; o anterior deixa
   * de valer. Vale dez minutos e uma vez só.
   */
  gerarCodigoTelegram(): Promise<CodigoTelegram>;
  /** Os Telegrams ligados aos membros da família, pelo nome. */
  vinculosTelegram(): Promise<VinculoTelegram[]>;
  /** Desliga um Telegram: cada um o seu; o admin, qualquer um da família. */
  desvincularTelegram(id: string): Promise<void>;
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

/** Os limites pelo mês em que começam; no mesmo mês, pela categoria (para não variar). */
export function ordenarOrcamentos(itens: Orcamento[]): Orcamento[] {
  return [...itens].sort((a, b) => a.mes.localeCompare(b.mes) || a.categoriaId.localeCompare(b.categoriaId));
}

/** As contas fixas pelo dia do vencimento; no mesmo dia, pela descrição (e pelo id, para não variar). */
export function ordenarRecorrencias(itens: Recorrencia[]): Recorrencia[] {
  return [...itens].sort(
    (a, b) => a.dia - b.dia || a.descricao.localeCompare(b.descricao, "pt-BR") || a.id.localeCompare(b.id),
  );
}
