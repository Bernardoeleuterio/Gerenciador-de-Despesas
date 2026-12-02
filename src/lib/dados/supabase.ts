import {
  isAuthRetryableFetchError,
  type RealtimeChannel,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { somarDias } from "@/lib/lancamento-rapido/datas";
import {
  ErroRepositorio,
  ordenarOrcamentos,
  ordenarPor,
  ordenarRecorrencias,
  type AlteracaoConta,
  type AlteracaoDasParcelas,
  type AlteracaoLancamento,
  type AlteracaoMeta,
  type AlteracaoRecorrencia,
  type Categoria,
  type CodigoErro,
  type CodigoTelegram,
  type Conta,
  type Convite,
  type Familia,
  type Lancamento,
  type Membro,
  type Meta,
  type MovimentoDaMeta,
  type NovaConta,
  type NovaMeta,
  type NovaRecorrencia,
  type NovoConvite,
  type NovoLancamento,
  type NovoMovimento,
  type Orcamento,
  type Recorrencia,
  type Regra,
  type Repositorio,
  type VinculoTelegram,
} from "./repositorio";
import {
  limitesDoMes,
  validarAlteracaoConta,
  validarAlteracaoDasParcelas,
  validarAlteracaoLancamento,
  validarAlteracaoMeta,
  validarAlteracaoRecorrencia,
  validarNovaConta,
  validarNovaMeta,
  validarNovaRecorrencia,
  validarNovoConvite,
  validarNovoLancamento,
  validarNovoMovimento,
  validarOrcamento,
  validarParcelas,
  validarPeriodo,
  validarRegra,
} from "./validacao";

// As linhas como o banco devolve (snake_case).
interface LinhaMembro {
  id: string;
  familia_id: string;
  apelido: string;
  papel: Membro["papel"];
}

interface LinhaConta {
  id: string;
  nome: string;
  tipo: Conta["tipo"];
  dono_id: string | null;
  dia_fechamento: number | null;
  dia_vencimento: number | null;
}

const COLUNAS_CONTA = "id, nome, tipo, dono_id, dia_fechamento, dia_vencimento";

const COLUNA_CONTA: Record<keyof NovaConta, keyof LinhaConta> = {
  nome: "nome",
  tipo: "tipo",
  donoId: "dono_id",
  diaFechamento: "dia_fechamento",
  diaVencimento: "dia_vencimento",
};

function paraConta(linha: LinhaConta): Conta {
  return {
    id: linha.id,
    nome: linha.nome,
    tipo: linha.tipo,
    donoId: linha.dono_id,
    diaFechamento: linha.dia_fechamento,
    diaVencimento: linha.dia_vencimento,
  };
}

interface LinhaLancamento {
  id: string;
  tipo: Lancamento["tipo"];
  valor_centavos: number;
  data: string;
  descricao: string;
  categoria_id: string;
  conta_id: string | null;
  pago_por: string | null;
  status: Lancamento["status"];
  parcelamento_id: string | null;
  parcela_num: number | null;
  parcela_total: number | null;
  tags: string[];
}

interface LinhaRegra {
  id: string;
  termo: string;
  categoria_id: string;
}

const COLUNAS_REGRA = "id, termo, categoria_id";

function paraRegra(linha: LinhaRegra): Regra {
  return { id: linha.id, termo: linha.termo, categoriaId: linha.categoria_id };
}

// Uma string só (sem "+"): o supabase-js lê o tipo das colunas a partir do texto
const COLUNAS_LANCAMENTO =
  "id, tipo, valor_centavos, data, descricao, categoria_id, conta_id, pago_por, status, parcelamento_id, parcela_num, parcela_total, tags";

interface LinhaRecorrencia {
  id: string;
  tipo: Recorrencia["tipo"];
  descricao: string;
  valor_centavos: number;
  dia: number;
  categoria_id: string;
  conta_id: string | null;
  pago_por: string | null;
}

const COLUNAS_RECORRENCIA = "id, tipo, descricao, valor_centavos, dia, categoria_id, conta_id, pago_por";

const COLUNA_RECORRENCIA: Record<keyof NovaRecorrencia, keyof LinhaRecorrencia> = {
  tipo: "tipo",
  descricao: "descricao",
  valorCentavos: "valor_centavos",
  dia: "dia",
  categoriaId: "categoria_id",
  contaId: "conta_id",
  pagoPor: "pago_por",
};

function paraRecorrencia(linha: LinhaRecorrencia): Recorrencia {
  return {
    id: linha.id,
    tipo: linha.tipo,
    descricao: linha.descricao,
    valorCentavos: Number(linha.valor_centavos),
    dia: linha.dia,
    categoriaId: linha.categoria_id,
    contaId: linha.conta_id,
    pagoPor: linha.pago_por,
  };
}

interface LinhaOrcamento {
  id: string;
  categoria_id: string;
  mes: string;
  limite_centavos: number | null;
}

const COLUNAS_ORCAMENTO = "id, categoria_id, mes, limite_centavos";

function paraOrcamento(linha: LinhaOrcamento): Orcamento {
  return {
    id: linha.id,
    categoriaId: linha.categoria_id,
    // O banco guarda o primeiro dia do mês; a tela fala do mês
    mes: linha.mes.slice(0, 7),
    limiteCentavos: linha.limite_centavos === null ? null : Number(linha.limite_centavos),
  };
}

interface LinhaMeta {
  id: string;
  nome: string;
  alvo_centavos: number;
  por_mes_centavos: number;
  desde: string;
}

const COLUNAS_META = "id, nome, alvo_centavos, por_mes_centavos, desde";

const COLUNA_META: Record<keyof AlteracaoMeta, keyof LinhaMeta> = {
  nome: "nome",
  alvoCentavos: "alvo_centavos",
  porMesCentavos: "por_mes_centavos",
};

function paraMeta(linha: LinhaMeta): Meta {
  return {
    id: linha.id,
    nome: linha.nome,
    alvoCentavos: Number(linha.alvo_centavos),
    porMesCentavos: Number(linha.por_mes_centavos),
    desde: linha.desde.slice(0, 7),
  };
}

interface LinhaMovimento {
  id: string;
  meta_id: string;
  data: string;
  valor_centavos: number;
}

const COLUNAS_MOVIMENTO = "id, meta_id, data, valor_centavos";

function paraMovimento(linha: LinhaMovimento): MovimentoDaMeta {
  return { id: linha.id, metaId: linha.meta_id, data: linha.data, valorCentavos: Number(linha.valor_centavos) };
}

/** O `max_rows` do PostgREST: mais que isso numa consulta, só em páginas. */
const LINHAS_POR_PAGINA = 1_000;

/** Para dar a cada canal do tempo real um nome que não se repete. */
let canaisAbertos = 0;

const COLUNA: Record<keyof NovoLancamento, keyof LinhaLancamento> = {
  tipo: "tipo",
  valorCentavos: "valor_centavos",
  data: "data",
  descricao: "descricao",
  categoriaId: "categoria_id",
  contaId: "conta_id",
  pagoPor: "pago_por",
  status: "status",
  tags: "tags",
};

function paraLancamento(linha: LinhaLancamento): Lancamento {
  return {
    id: linha.id,
    tipo: linha.tipo,
    valorCentavos: Number(linha.valor_centavos),
    data: linha.data,
    descricao: linha.descricao,
    categoriaId: linha.categoria_id,
    contaId: linha.conta_id,
    pagoPor: linha.pago_por,
    status: linha.status,
    parcela:
      linha.parcelamento_id === null
        ? null
        : { parcelamentoId: linha.parcelamento_id, numero: linha.parcela_num!, total: linha.parcela_total! },
    tags: linha.tags ?? [],
  };
}

/** A linha que um lançamento novo vira no banco. */
function linhaNova(dados: NovoLancamento, familiaId: string, euId: string) {
  return {
    familia_id: familiaId,
    tipo: dados.tipo,
    valor_centavos: dados.valorCentavos,
    data: dados.data,
    descricao: dados.descricao,
    categoria_id: dados.categoriaId,
    conta_id: dados.contaId ?? null,
    pago_por: dados.pagoPor === undefined ? euId : dados.pagoPor,
    status: dados.status ?? "pago",
    tags: dados.tags ?? [],
    // criado_por fica com o banco: o default é auth.uid(), e o RLS confere
  };
}

/** As parcelas de uma compra, da primeira à última. */
function porParcela(linhas: LinhaLancamento[]): Lancamento[] {
  return linhas.map(paraLancamento).sort((a, b) => a.parcela!.numero - b.parcela!.numero);
}

// Códigos do Postgres e do PostgREST, traduzidos para o que a tela sabe tratar.
const DADO_INVALIDO = new Set([
  "23502", // faltou campo obrigatório
  "23503", // FK composta: aponta para algo que não é desta família
  "23505", // repetido (ex.: dois convites para o mesmo e-mail)
  "23514", // check da tabela
  "22P02", // texto onde se esperava uuid ou número
  "22003", // número fora da faixa
  "22007", // data mal formada
  "22008", // data que não existe
]);
const SEM_PERMISSAO = new Set(["42501", "PGRST301", "PGRST302", "PGRST303"]);

const MENSAGEM: Record<CodigoErro, string> = {
  invalido: "O banco recusou os dados: confira o que foi preenchido.",
  nao_encontrado: "Lançamento não encontrado.",
  sem_permissao: "Você não tem permissão para isso.",
  indisponivel: "Não deu para falar com o servidor. Tente de novo.",
};

/** O erro do banco vira um código; o original fica em `cause`, fora da tela. */
function traduzir(erro: { code?: string; message: string }): ErroRepositorio {
  const codigo: CodigoErro = DADO_INVALIDO.has(erro.code ?? "")
    ? "invalido"
    : SEM_PERMISSAO.has(erro.code ?? "")
      ? "sem_permissao"
      : "indisponivel";
  return new ErroRepositorio(codigo, MENSAGEM[codigo], { cause: erro });
}

function naoEncontrado(mensagem = "Lançamento não encontrado."): ErroRepositorio {
  return new ErroRepositorio("nao_encontrado", mensagem);
}

function exigirAdmin(eu: Membro): void {
  if (eu.papel !== "admin") {
    throw new ErroRepositorio("sem_permissao", "Só o admin da família faz isso.");
  }
}

/** Um id que nem tem forma de uuid não existe — igual à demo, sem ir ao banco. */
const FORMA_DE_UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

interface Contexto {
  familia: Familia;
  eu: Membro;
}

/**
 * A versão da família: os dados moram no Supabase e quem garante as regras é o
 * banco (RLS, FKs compostas, checks). A validação daqui só adianta o erro.
 *
 * Toda consulta filtra pela família de quem está logado. O RLS já impediria
 * ver outra família; o filtro deixa a intenção explícita e usa o índice.
 */
export class RepositorioSupabase implements Repositorio {
  private contextoEmUso: Promise<Contexto> | null = null;
  private usuarioDoContexto: string | null = null;

  constructor(private readonly cliente: SupabaseClient) {
    // Saiu ou trocou de conta: a família e o membro guardados são de outra pessoa.
    cliente.auth.onAuthStateChange((_evento, sessao) => {
      if ((sessao?.user.id ?? null) !== this.usuarioDoContexto) this.contextoEmUso = null;
    });
  }

  async familia(): Promise<Familia> {
    return { ...(await this.contexto()).familia };
  }

  async euMesmo(): Promise<Membro> {
    return { ...(await this.contexto()).eu };
  }

  async membros(): Promise<Membro[]> {
    const linhas = await this.listar<LinhaMembro>("membros", "id, familia_id, apelido, papel");
    return ordenarPor(
      linhas.map(({ id, apelido, papel }) => ({ id, apelido, papel })),
      (membro) => membro.apelido,
    );
  }

  async categorias(): Promise<Categoria[]> {
    const linhas = await this.listar<Categoria>("categorias", "id, nome, icone, tipo");
    return ordenarPor(linhas, (categoria) => categoria.nome);
  }

  async contas(): Promise<Conta[]> {
    const linhas = await this.listar<LinhaConta>("contas", COLUNAS_CONTA);
    return ordenarPor(linhas.map(paraConta), (conta) => conta.nome);
  }

  async criarConta(nova: NovaConta): Promise<Conta> {
    const dados = validarNovaConta(nova);
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from("contas")
      .insert({
        familia_id: familia.id,
        nome: dados.nome,
        tipo: dados.tipo,
        dono_id: dados.donoId ?? null,
        dia_fechamento: dados.diaFechamento ?? null,
        dia_vencimento: dados.diaVencimento ?? null,
      })
      .select(COLUNAS_CONTA)
      .single();
    if (error) throw traduzir(error);
    return paraConta(data as LinhaConta);
  }

  async alterarConta(id: string, mudancas: AlteracaoConta): Promise<Conta> {
    const dados = validarAlteracaoConta(mudancas);
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado("Conta não encontrada.");
    // Os dias do cartão, conferidos com a conta inteira, ficam com o check do banco
    const colunas = Object.fromEntries(
      Object.entries(dados)
        .filter(([, valor]) => valor !== undefined)
        .map(([campo, valor]) => [COLUNA_CONTA[campo as keyof NovaConta], valor]),
    );
    const { familia } = await this.contexto();
    const tabela = this.cliente.from("contas");
    const consulta =
      Object.keys(colunas).length === 0 ? tabela.select(COLUNAS_CONTA) : tabela.update(colunas).select(COLUNAS_CONTA);
    const { data, error } = await consulta.eq("id", id).eq("familia_id", familia.id).maybeSingle();
    if (error) throw traduzir(error);
    if (!data) throw naoEncontrado("Conta não encontrada.");
    return paraConta(data as LinhaConta);
  }

  async excluirConta(id: string): Promise<void> {
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado("Conta não encontrada.");
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from("contas")
      .delete()
      .eq("id", id)
      .eq("familia_id", familia.id)
      .select("id");
    if (error) throw traduzir(error);
    if (data.length === 0) throw naoEncontrado("Conta não encontrada.");
  }

  async lancamentosDoMes(mes: string): Promise<Lancamento[]> {
    const { inicio, fimExclusivo } = limitesDoMes(mes);
    return this.buscarLancamentos(inicio, fimExclusivo);
  }

  async lancamentosEntre(inicio: string, fim: string): Promise<Lancamento[]> {
    validarPeriodo(inicio, fim);
    return this.buscarLancamentos(inicio, somarDias(fim, 1));
  }

  /** Os lançamentos de `inicio` (inclusive) até `fimExclusivo`, do mais recente para o mais antigo. */
  private async buscarLancamentos(inicio: string, fimExclusivo: string): Promise<Lancamento[]> {
    const { familia } = await this.contexto();

    // O PostgREST corta a resposta em `max_rows` linhas sem avisar: um mês maior
    // que isso vem em páginas, senão o total da tela sairia menor que o do banco.
    const linhas = new Map<string, LinhaLancamento>();
    let lidas = 0;
    let noBanco = Infinity;
    while (lidas < noBanco) {
      const { data, error, count } = await this.cliente
        .from("lancamentos")
        .select(COLUNAS_LANCAMENTO, { count: "exact" })
        .eq("familia_id", familia.id)
        .gte("data", inicio)
        .lt("data", fimExclusivo)
        .order("data", { ascending: false })
        .order("criado_em", { ascending: false })
        // Desempate fixo: sem ele, linhas da mesma hora podem trocar de página
        .order("id")
        .range(lidas, lidas + LINHAS_POR_PAGINA - 1);
      if (error) throw traduzir(error);
      if (data.length === 0) break; // o mês encolheu entre uma página e outra
      lidas += data.length;
      noBanco = count ?? 0;
      // Pelo id: um lançamento novo no meio da paginação empurra outro para a
      // página seguinte, e ele viria duas vezes. (O que mudar no meio do caminho
      // chega como aviso do tempo real, e a tela busca de novo.)
      for (const linha of data as LinhaLancamento[]) linhas.set(linha.id, linha);
    }
    return [...linhas.values()].map(paraLancamento);
  }

  async criarLancamento(novo: NovoLancamento): Promise<Lancamento> {
    const dados = validarNovoLancamento(novo);
    const { familia, eu } = await this.contexto();
    const { data, error } = await this.cliente
      .from("lancamentos")
      .insert(linhaNova(dados, familia.id, eu.id))
      .select(COLUNAS_LANCAMENTO)
      .single();
    if (error) throw traduzir(error);
    return paraLancamento(data as LinhaLancamento);
  }

  async criarParcelas(parcelas: NovoLancamento[]): Promise<Lancamento[]> {
    const todas = validarParcelas(parcelas);
    const { familia, eu } = await this.contexto();
    // Um insert só: ou entram todas as parcelas, ou nenhuma
    const parcelamentoId = crypto.randomUUID();
    const { data, error } = await this.cliente
      .from("lancamentos")
      .insert(
        todas.map((dados, indice) => ({
          ...linhaNova(dados, familia.id, eu.id),
          parcelamento_id: parcelamentoId,
          parcela_num: indice + 1,
          parcela_total: todas.length,
        })),
      )
      .select(COLUNAS_LANCAMENTO);
    if (error) throw traduzir(error);
    return porParcela(data as LinhaLancamento[]);
  }

  async alterarParcelas(parcelamentoId: string, mudancas: AlteracaoDasParcelas): Promise<Lancamento[]> {
    const dados = validarAlteracaoDasParcelas(mudancas);
    if (!FORMA_DE_UUID.test(parcelamentoId)) throw naoEncontrado("Compra parcelada não encontrada.");
    const colunas = Object.fromEntries(
      Object.entries(dados)
        .filter(([, valor]) => valor !== undefined)
        .map(([campo, valor]) => [COLUNA[campo as keyof NovoLancamento], valor]),
    );
    const { familia } = await this.contexto();
    const tabela = this.cliente.from("lancamentos");
    const consulta =
      Object.keys(colunas).length === 0
        ? tabela.select(COLUNAS_LANCAMENTO)
        : tabela.update(colunas).select(COLUNAS_LANCAMENTO);
    const { data, error } = await consulta.eq("parcelamento_id", parcelamentoId).eq("familia_id", familia.id);
    if (error) throw traduzir(error);
    if (data.length === 0) throw naoEncontrado("Compra parcelada não encontrada.");
    return porParcela(data as LinhaLancamento[]);
  }

  async excluirParcelas(parcelamentoId: string): Promise<Lancamento[]> {
    if (!FORMA_DE_UUID.test(parcelamentoId)) throw naoEncontrado("Compra parcelada não encontrada.");
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from("lancamentos")
      .delete()
      .eq("parcelamento_id", parcelamentoId)
      .eq("familia_id", familia.id)
      .select(COLUNAS_LANCAMENTO);
    if (error) throw traduzir(error);
    if (data.length === 0) throw naoEncontrado("Compra parcelada não encontrada.");
    return porParcela(data as LinhaLancamento[]);
  }

  async alterarLancamento(id: string, mudancas: AlteracaoLancamento): Promise<Lancamento> {
    const dados = validarAlteracaoLancamento(mudancas);
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado();

    const colunas = Object.fromEntries(
      Object.entries(dados)
        .filter(([, valor]) => valor !== undefined)
        .map(([campo, valor]) => [COLUNA[campo as keyof NovoLancamento], valor]),
    );
    const { familia } = await this.contexto();
    const tabela = this.cliente.from("lancamentos");
    const consulta =
      Object.keys(colunas).length === 0
        ? tabela.select(COLUNAS_LANCAMENTO)
        : tabela.update(colunas).select(COLUNAS_LANCAMENTO);
    const { data, error } = await consulta
      .eq("id", id)
      .eq("familia_id", familia.id)
      .maybeSingle();
    if (error) throw traduzir(error);
    if (!data) throw naoEncontrado();
    return paraLancamento(data as LinhaLancamento);
  }

  async excluirLancamento(id: string): Promise<void> {
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado();
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from("lancamentos")
      .delete()
      .eq("id", id)
      .eq("familia_id", familia.id)
      .select("id");
    if (error) throw traduzir(error);
    if (data.length === 0) throw naoEncontrado();
  }

  async convites(): Promise<Convite[]> {
    // Para quem não é admin, o RLS devolve a lista vazia
    const linhas = await this.listar<Convite>("convites", "id, email, apelido, papel");
    return ordenarPor(linhas, (convite) => convite.apelido);
  }

  async convidar(novo: NovoConvite): Promise<Convite> {
    const dados = validarNovoConvite(novo);
    const { familia, eu } = await this.contexto();
    exigirAdmin(eu);
    // Se a pessoa já tem conta, o banco transforma o convite em membro na hora
    const { data, error } = await this.cliente
      .from("convites")
      .insert({
        familia_id: familia.id,
        email: dados.email,
        apelido: dados.apelido,
        papel: dados.papel ?? "membro",
      })
      .select("id, email, apelido, papel")
      .single();
    if (error?.code === "23505") {
      throw new ErroRepositorio("invalido", "Já existe um convite para esse e-mail.", { cause: error });
    }
    if (error) throw traduzir(error);
    return data as Convite;
  }

  async cancelarConvite(id: string): Promise<void> {
    const { familia, eu } = await this.contexto();
    exigirAdmin(eu);
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado("Convite não encontrado.");
    const { data, error } = await this.cliente
      .from("convites")
      .delete()
      .eq("id", id)
      .eq("familia_id", familia.id)
      .select("id");
    if (error) throw traduzir(error);
    if (data.length === 0) throw naoEncontrado("Convite não encontrado.");
  }

  async removerMembro(id: string): Promise<void> {
    const { familia, eu } = await this.contexto();
    exigirAdmin(eu);
    if (id === eu.id) throw new ErroRepositorio("invalido", "Você não pode remover a si mesmo.");
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado("Membro não encontrado.");
    // Os lançamentos ficam: o banco põe "quem pagou" como nulo (on delete set null)
    const { data, error } = await this.cliente
      .from("membros")
      .delete()
      .eq("id", id)
      .eq("familia_id", familia.id)
      .select("id");
    if (error) throw traduzir(error);
    if (data.length === 0) throw naoEncontrado("Membro não encontrado.");
  }

  async regras(): Promise<Regra[]> {
    const linhas = await this.listar<LinhaRegra>("regras", COLUNAS_REGRA);
    return ordenarPor(linhas.map(paraRegra), (regra) => regra.termo);
  }

  async salvarRegra(termo: string, categoriaId: string): Promise<Regra> {
    const dados = validarRegra(termo, categoriaId);
    const { familia } = await this.contexto();
    const tabela = () => this.cliente.from("regras");

    // Já existe? Troca a categoria. Senão, cria. (Dois em paralelo criando o
    // mesmo termo: o segundo esbarra no unique e cai na troca.)
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const trocada = await tabela()
        .update({ categoria_id: dados.categoriaId })
        .eq("familia_id", familia.id)
        .eq("termo", dados.termo)
        .select(COLUNAS_REGRA);
      if (trocada.error) throw traduzir(trocada.error);
      if (trocada.data.length > 0) return paraRegra(trocada.data[0] as LinhaRegra);

      const criada = await tabela()
        .insert({ familia_id: familia.id, termo: dados.termo, categoria_id: dados.categoriaId })
        .select(COLUNAS_REGRA)
        .single();
      if (!criada.error) return paraRegra(criada.data as LinhaRegra);
      if (criada.error.code !== "23505") throw traduzir(criada.error);
    }
    throw new ErroRepositorio("indisponivel", MENSAGEM.indisponivel);
  }

  async recorrencias(): Promise<Recorrencia[]> {
    const linhas = await this.listar<LinhaRecorrencia>("recorrencias", COLUNAS_RECORRENCIA);
    return ordenarRecorrencias(linhas.map(paraRecorrencia));
  }

  async criarRecorrencia(nova: NovaRecorrencia): Promise<Recorrencia> {
    const dados = validarNovaRecorrencia(nova);
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from("recorrencias")
      .insert({
        familia_id: familia.id,
        tipo: dados.tipo,
        descricao: dados.descricao,
        valor_centavos: dados.valorCentavos,
        dia: dados.dia,
        categoria_id: dados.categoriaId,
        conta_id: dados.contaId ?? null,
        pago_por: dados.pagoPor ?? null,
      })
      .select(COLUNAS_RECORRENCIA)
      .single();
    if (error) throw traduzir(error);
    return paraRecorrencia(data as LinhaRecorrencia);
  }

  async alterarRecorrencia(id: string, mudancas: AlteracaoRecorrencia): Promise<Recorrencia> {
    const dados = validarAlteracaoRecorrencia(mudancas);
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado("Conta fixa não encontrada.");

    const colunas = Object.fromEntries(
      Object.entries(dados)
        .filter(([, valor]) => valor !== undefined)
        .map(([campo, valor]) => [COLUNA_RECORRENCIA[campo as keyof NovaRecorrencia], valor]),
    );
    const { familia } = await this.contexto();
    const tabela = this.cliente.from("recorrencias");
    // O previsto ainda não pago muda junto: quem faz é um gatilho do banco
    const consulta =
      Object.keys(colunas).length === 0
        ? tabela.select(COLUNAS_RECORRENCIA)
        : tabela.update(colunas).select(COLUNAS_RECORRENCIA);
    const { data, error } = await consulta.eq("id", id).eq("familia_id", familia.id).maybeSingle();
    if (error) throw traduzir(error);
    if (!data) throw naoEncontrado("Conta fixa não encontrada.");
    return paraRecorrencia(data as LinhaRecorrencia);
  }

  async excluirRecorrencia(id: string): Promise<void> {
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado("Conta fixa não encontrada.");
    const { familia } = await this.contexto();
    // Os previstos saem junto e o que foi pago fica: um gatilho e a FK do banco
    const { data, error } = await this.cliente
      .from("recorrencias")
      .delete()
      .eq("id", id)
      .eq("familia_id", familia.id)
      .select("id");
    if (error) throw traduzir(error);
    if (data.length === 0) throw naoEncontrado("Conta fixa não encontrada.");
  }

  async gerarPrevistos(): Promise<number> {
    // O mês é o do relógio do banco, em São Paulo; o RLS limita à família de quem chama
    const { data, error } = await this.cliente.rpc("gerar_previstos_do_mes");
    if (error) throw traduzir(error);
    return Number(data);
  }

  async orcamentos(): Promise<Orcamento[]> {
    const linhas = await this.listar<LinhaOrcamento>("orcamentos", COLUNAS_ORCAMENTO);
    return ordenarOrcamentos(linhas.map(paraOrcamento));
  }

  async definirOrcamento(categoriaId: string, mes: string, limiteCentavos: number | null): Promise<Orcamento> {
    const dados = validarOrcamento(categoriaId, mes, limiteCentavos);
    const { familia } = await this.contexto();
    const tabela = () => this.cliente.from("orcamentos");
    const primeiroDia = `${dados.mes}-01`;

    // Já existe no mês? Troca o limite. Senão, cria. (Duas pessoas criando ao
    // mesmo tempo: a segunda esbarra no unique e cai na troca.) A categoria de
    // outra família, ou de receita, o banco recusa pela FK composta.
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const trocado = await tabela()
        .update({ limite_centavos: dados.limiteCentavos })
        .eq("familia_id", familia.id)
        .eq("categoria_id", dados.categoriaId)
        .eq("mes", primeiroDia)
        .select(COLUNAS_ORCAMENTO);
      if (trocado.error) throw traduzir(trocado.error);
      if (trocado.data.length > 0) return paraOrcamento(trocado.data[0] as LinhaOrcamento);

      const criado = await tabela()
        .insert({
          familia_id: familia.id,
          categoria_id: dados.categoriaId,
          mes: primeiroDia,
          limite_centavos: dados.limiteCentavos,
        })
        .select(COLUNAS_ORCAMENTO)
        .single();
      if (!criado.error) return paraOrcamento(criado.data as LinhaOrcamento);
      if (criado.error.code !== "23505") throw traduzir(criado.error);
    }
    throw new ErroRepositorio("indisponivel", MENSAGEM.indisponivel);
  }

  async excluirOrcamento(id: string): Promise<void> {
    await this.excluir("orcamentos", id, "Limite não encontrado.");
  }

  async metas(): Promise<Meta[]> {
    const linhas = await this.listar<LinhaMeta>("metas", COLUNAS_META);
    return ordenarPor(linhas.map(paraMeta), (meta) => meta.nome);
  }

  async criarMeta(nova: NovaMeta): Promise<Meta> {
    const dados = validarNovaMeta(nova);
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from("metas")
      .insert({
        familia_id: familia.id,
        nome: dados.nome,
        alvo_centavos: dados.alvoCentavos,
        por_mes_centavos: dados.porMesCentavos,
        // Sem o "desde", o banco usa o mês de hoje em São Paulo
        ...(dados.desde ? { desde: `${dados.desde}-01` } : {}),
      })
      .select(COLUNAS_META)
      .single();
    if (error?.code === "23505") {
      throw new ErroRepositorio("invalido", "Já existe uma meta com esse nome.", { cause: error });
    }
    if (error) throw traduzir(error);
    return paraMeta(data as LinhaMeta);
  }

  async alterarMeta(id: string, mudancas: AlteracaoMeta): Promise<Meta> {
    const dados = validarAlteracaoMeta(mudancas);
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado("Meta não encontrada.");
    const colunas = Object.fromEntries(
      Object.entries(dados)
        .filter(([, valor]) => valor !== undefined)
        .map(([campo, valor]) => [COLUNA_META[campo as keyof AlteracaoMeta], valor]),
    );
    const { familia } = await this.contexto();
    const tabela = this.cliente.from("metas");
    const consulta =
      Object.keys(colunas).length === 0 ? tabela.select(COLUNAS_META) : tabela.update(colunas).select(COLUNAS_META);
    const { data, error } = await consulta.eq("id", id).eq("familia_id", familia.id).maybeSingle();
    if (error?.code === "23505") {
      throw new ErroRepositorio("invalido", "Já existe uma meta com esse nome.", { cause: error });
    }
    if (error) throw traduzir(error);
    if (!data) throw naoEncontrado("Meta não encontrada.");
    return paraMeta(data as LinhaMeta);
  }

  async excluirMeta(id: string): Promise<void> {
    // O que foi guardado nela sai junto: "on delete cascade" no banco
    await this.excluir("metas", id, "Meta não encontrada.");
  }

  async movimentosDasMetas(): Promise<MovimentoDaMeta[]> {
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from("movimentos_das_metas")
      .select(COLUNAS_MOVIMENTO)
      .eq("familia_id", familia.id)
      .order("data", { ascending: false })
      .order("criado_em", { ascending: false })
      .order("id");
    if (error) throw traduzir(error);
    return (data as LinhaMovimento[]).map(paraMovimento);
  }

  async movimentarMeta(novo: NovoMovimento): Promise<MovimentoDaMeta> {
    const dados = validarNovoMovimento(novo);
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from("movimentos_das_metas")
      .insert({ familia_id: familia.id, meta_id: dados.metaId, data: dados.data, valor_centavos: dados.valorCentavos })
      .select(COLUNAS_MOVIMENTO)
      .single();
    if (error) throw traduzir(error);
    return paraMovimento(data as LinhaMovimento);
  }

  async excluirMovimento(id: string): Promise<void> {
    await this.excluir("movimentos_das_metas", id, "Movimento não encontrado.");
  }

  /**
   * Tempo real pelo Supabase Realtime (Postgres Changes). Inclusão e alteração
   * chegam filtradas pela família, e o Realtime ainda confere o RLS de quem
   * observa. Exclusão é diferente: não aceita filtro nem passa pelo RLS, e
   * chega só com o id, de qualquer família. Serve de aviso mesmo assim, porque
   * o aviso não carrega dado: quem busca de novo só recebe o que o RLS deixa.
   */
  async gerarCodigoTelegram(): Promise<CodigoTelegram> {
    const { familia, eu } = await this.contexto();
    const tabela = () => this.cliente.from("telegram_codigos");
    // O código e a validade vêm do banco; o app só diz de quem é. Gerar de novo
    // troca o anterior. O código é único entre as famílias: se o sorteio bater
    // com o de alguém, sorteia de novo.
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const apagado = await tabela().delete().eq("membro_id", eu.id);
      if (apagado.error) throw traduzir(apagado.error);
      const { data, error } = await tabela()
        .insert({ membro_id: eu.id, familia_id: familia.id })
        .select("codigo, expira_em")
        .single();
      if (!error) {
        const linha = data as { codigo: string; expira_em: string };
        return { codigo: linha.codigo, expiraEm: new Date(linha.expira_em).toISOString() };
      }
      if (error.code !== "23505") throw traduzir(error);
    }
    throw new ErroRepositorio("indisponivel", MENSAGEM.indisponivel);
  }

  async vinculosTelegram(): Promise<VinculoTelegram[]> {
    const linhas = await this.listar<{ id: string; membro_id: string; nome: string }>(
      "telegram_vinculos",
      "id, membro_id, nome",
    );
    return ordenarPor(
      linhas.map((linha) => ({ id: linha.id, membroId: linha.membro_id, nome: linha.nome })),
      (vinculo) => vinculo.nome,
    );
  }

  async desvincularTelegram(id: string): Promise<void> {
    // O RLS deixa cada um desligar o seu, e o admin, qualquer um
    await this.excluir("telegram_vinculos", id, "Telegram não encontrado.");
  }

  observarLancamentos(aoMudar: () => void): () => void {
    let parado = false;
    let canal: RealtimeChannel | null = null;
    const avisar = () => {
      if (!parado) aoMudar();
    };

    this.contexto().then(
      ({ familia }) => {
        if (parado) return;
        const tabela = { schema: "public", table: "lancamentos" } as const;
        const daFamilia = `familia_id=eq.${familia.id}`;
        canal = this.cliente
          // Nome único: o cliente reaproveita canais de mesmo nome, e cada
          // observador precisa do seu
          .channel(`lancamentos:${familia.id}:${++canaisAbertos}`, {
            // Só diz "conectado" quando o banco já está mandando as mudanças
            config: { postgres_changes_options: { wait: true } },
          })
          .on("postgres_changes", { ...tabela, event: "INSERT", filter: daFamilia }, avisar)
          .on("postgres_changes", { ...tabela, event: "UPDATE", filter: daFamilia }, avisar)
          .on("postgres_changes", { ...tabela, event: "DELETE" }, avisar)
          .subscribe((estado, erro) => {
            // Conectou, ou reconectou depois de o celular dormir: o que mudou
            // enquanto isso não veio como evento, então avisa também
            if (estado === "SUBSCRIBED") avisar();
            if (estado === "CHANNEL_ERROR") {
              console.warn("Tempo real indisponível; a tela atualiza ao voltar para o app.", erro);
            }
          });
      },
      // Sem login ou sem família não há o que observar: a tela já mostra o motivo
      () => {},
    );

    return () => {
      parado = true;
      if (canal) void this.cliente.removeChannel(canal);
    };
  }

  /** Exclui pelo id, só da família; o que não existe (ou é de outra família) dá nao_encontrado. */
  private async excluir(tabela: string, id: string, mensagem: string): Promise<void> {
    if (!FORMA_DE_UUID.test(id)) throw naoEncontrado(mensagem);
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from(tabela)
      .delete()
      .eq("id", id)
      .eq("familia_id", familia.id)
      .select("id");
    if (error) throw traduzir(error);
    if (data.length === 0) throw naoEncontrado(mensagem);
  }

  private async listar<T>(tabela: string, colunas: string): Promise<T[]> {
    const { familia } = await this.contexto();
    const { data, error } = await this.cliente
      .from(tabela)
      .select(colunas)
      .eq("familia_id", familia.id);
    if (error) throw traduzir(error);
    return data as T[];
  }

  /** Quem está logado e de que família: buscado uma vez, guardado até trocar de conta. */
  private contexto(): Promise<Contexto> {
    this.contextoEmUso ??= this.carregarContexto().catch((erro: unknown) => {
      this.contextoEmUso = null; // falhou: a próxima chamada tenta de novo
      throw erro;
    });
    return this.contextoEmUso;
  }

  private async carregarContexto(): Promise<Contexto> {
    const { data: usuario, error: erroLogin } = await this.cliente.auth.getUser();
    if (erroLogin && isAuthRetryableFetchError(erroLogin)) {
      throw new ErroRepositorio("indisponivel", MENSAGEM.indisponivel, { cause: erroLogin });
    }
    if (!usuario.user) {
      throw new ErroRepositorio("sem_permissao", "Entre na sua conta para continuar.", {
        cause: erroLogin,
      });
    }
    const usuarioId = usuario.user.id;

    // Caixa único: uma família por pessoa. Se um dia houver mais, vale a primeira.
    const membro = await this.cliente
      .from("membros")
      .select("id, familia_id, apelido, papel")
      .eq("user_id", usuarioId)
      .order("criado_em")
      .limit(1)
      .maybeSingle();
    if (membro.error) throw traduzir(membro.error);
    if (!membro.data) {
      throw new ErroRepositorio("sem_permissao", "Você ainda não faz parte de uma família.");
    }
    const eu = membro.data as LinhaMembro;

    const familia = await this.cliente
      .from("familias")
      .select("id, nome")
      .eq("id", eu.familia_id)
      .single();
    if (familia.error) throw traduzir(familia.error);

    this.usuarioDoContexto = usuarioId;
    return {
      familia: familia.data as Familia,
      eu: { id: eu.id, apelido: eu.apelido, papel: eu.papel },
    };
  }
}
