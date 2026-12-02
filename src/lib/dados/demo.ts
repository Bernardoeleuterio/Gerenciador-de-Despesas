import { hojeEmSaoPaulo } from "@/lib/lancamento-rapido/datas";
import { mesDe } from "@/lib/meses";
import { vencimentoNoMes } from "@/lib/recorrencias";
import { CATEGORIAS_PADRAO } from "./categorias-padrao";
import { VERSAO_DEMO, type EstadoDemo, type LancamentoGuardado, type RecorrenciaGuardada } from "./estado-demo";
import { familiaDeExemplo } from "./exemplo";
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
  conferirDiasDaConta,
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

/** O pedaço do localStorage que a demo usa — injetável, para testar sem navegador. */
export interface Armazenamento {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
}

/** O código para ligar o Telegram vale dez minutos, como no banco. */
const VALIDADE_DO_CODIGO_MS = 10 * 60_000;

export const CHAVE_DEMO = "gerenciador-de-despesas:demo";

/** Como a demo fica sabendo que outra aba do navegador gravou os dados. */
export interface OutrasAbas {
  /** Chama `aoGravar` a cada gravação de outra aba; devolve a função que para. */
  observar(aoGravar: () => void): () => void;
}

/**
 * As outras abas deste navegador: o localStorage dispara o evento "storage"
 * nas outras abas a cada gravação. É o "tempo real" da demo.
 */
export function outrasAbasDoNavegador(): OutrasAbas {
  return {
    observar(aoGravar) {
      const ouvir = (evento: StorageEvent) => {
        // Chave nula: alguém limpou o armazenamento inteiro
        if (evento.key === CHAVE_DEMO || evento.key === null) aoGravar();
      };
      window.addEventListener("storage", ouvir);
      return () => window.removeEventListener("storage", ouvir);
    },
  };
}

/** Uma família recém-criada, sem nenhum lançamento: é como os testes começam. */
export function familiaVazia(): EstadoDemo {
  const voce: Membro = { id: crypto.randomUUID(), apelido: "Visitante", papel: "admin" };
  const ana: Membro = { id: crypto.randomUUID(), apelido: "Ana", papel: "membro" };
  const conta = (nome: string, tipo: Conta["tipo"], extra: Partial<Conta> = {}): Conta => ({
    id: crypto.randomUUID(),
    nome,
    tipo,
    donoId: null,
    diaFechamento: null,
    diaVencimento: null,
    ...extra,
  });

  return {
    versao: VERSAO_DEMO,
    familia: { id: crypto.randomUUID(), nome: "Família Demo" },
    euId: voce.id,
    membros: [voce, ana],
    categorias: CATEGORIAS_PADRAO.map(({ nome, icone, tipo }) => ({ id: crypto.randomUUID(), nome, icone, tipo })),
    contas: [
      conta("Pix / débito", "conta"),
      conta("Cartão de crédito", "cartao", { donoId: voce.id, diaFechamento: 3, diaVencimento: 10 }),
      conta("Dinheiro", "dinheiro"),
    ],
    lancamentos: [],
    proximaSequencia: 1,
    convites: [],
    regras: [],
    recorrencias: [],
    orcamentos: [],
    metas: [],
    movimentosDasMetas: [],
  };
}

function carregar(armazenamento: Armazenamento | null): EstadoDemo | null {
  if (!armazenamento) return null;
  try {
    const texto = armazenamento.getItem(CHAVE_DEMO);
    if (!texto) return null;
    const estado = JSON.parse(texto) as Partial<EstadoDemo>;
    const valido =
      estado.versao === VERSAO_DEMO &&
      Array.isArray(estado.membros) &&
      Array.isArray(estado.categorias) &&
      Array.isArray(estado.contas) &&
      Array.isArray(estado.lancamentos);
    if (!valido) return null;
    // Guardado sem alguma das listas (convites, regras…): segue valendo, sem nenhum
    const lista = <T>(itens: T[] | undefined): T[] => (Array.isArray(itens) ? itens : []);
    return {
      ...(estado as EstadoDemo),
      convites: lista(estado.convites),
      regras: lista(estado.regras),
      recorrencias: lista(estado.recorrencias),
      orcamentos: lista(estado.orcamentos),
      metas: lista(estado.metas),
      movimentosDasMetas: lista(estado.movimentosDasMetas),
    };
  } catch {
    // JSON quebrado ou armazenamento bloqueado (aba anônima): começa do zero
    return null;
  }
}

/** Uma cópia só com o que a tela conhece: mexer nela não muda o que está guardado. */
function semSequencia(guardado: LancamentoGuardado): Lancamento {
  return {
    id: guardado.id,
    tipo: guardado.tipo,
    valorCentavos: guardado.valorCentavos,
    data: guardado.data,
    descricao: guardado.descricao,
    categoriaId: guardado.categoriaId,
    contaId: guardado.contaId,
    pagoPor: guardado.pagoPor,
    status: guardado.status,
    parcela: guardado.parcela ? { ...guardado.parcela } : null,
    tags: [...guardado.tags],
  };
}

/** Do mais recente para o mais antigo; no mesmo dia, o último lançado primeiro. */
function doMaisRecente(a: LancamentoGuardado, b: LancamentoGuardado): number {
  return b.data.localeCompare(a.data) || b.sequencia - a.sequencia;
}

/** A conta fixa como a tela vê: sem o controle de até quando já gerou. */
function semGeracao(guardada: RecorrenciaGuardada): Recorrencia {
  return {
    id: guardada.id,
    tipo: guardada.tipo,
    descricao: guardada.descricao,
    valorCentavos: guardada.valorCentavos,
    dia: guardada.dia,
    categoriaId: guardada.categoriaId,
    contaId: guardada.contaId,
    pagoPor: guardada.pagoPor,
  };
}

/**
 * A versão do portfólio: sem backend, sem login, sem chave. Cada visitante mexe
 * numa cópia que vive só no próprio navegador (localStorage).
 *
 * Sem banco para garantir as regras, quem garante é o código — as mesmas regras
 * do banco, conferidas pela mesma suíte de testes de contrato.
 */
export interface OpcoesDaDemo {
  /** Para saber quando outra aba do navegador gravou. */
  outrasAbas?: OutrasAbas | null;
  /**
   * Como a demo começa quando não há nada guardado: com a família de exemplo
   * (seis meses de gastos) ou vazia. Sem nada dito, vazia.
   */
  inicio?: "exemplo" | "vazia";
  /** O dia de hoje, `AAAA-MM-DD` — o exemplo termina nele. */
  hoje?: () => string;
}

export class RepositorioDemo implements Repositorio {
  private estado: EstadoDemo;
  private readonly observadores = new Set<() => void>();
  private readonly hoje: () => string;

  constructor(
    private readonly armazenamento: Armazenamento | null = null,
    opcoes: OpcoesDaDemo = {},
  ) {
    this.hoje = opcoes.hoje ?? (() => hojeEmSaoPaulo());
    const guardado = carregar(armazenamento);
    this.estado = guardado ?? (opcoes.inicio === "exemplo" ? familiaDeExemplo(this.hoje()) : familiaVazia());
    // Guarda já a família nova: outra aba que abrir depois usa a mesma, com os
    // mesmos ids, em vez de inventar a sua
    if (!guardado) this.salvar();
    // Outra aba gravou: o que está em memória ficou velho. Relê sempre, e não só
    // quando alguém observa — senão a próxima gravação daqui apagaria a de lá.
    opcoes.outrasAbas?.observar(() => {
      const gravado = carregar(this.armazenamento);
      if (gravado) this.estado = gravado;
      for (const avisar of this.observadores) avisar();
    });
  }

  async familia(): Promise<Familia> {
    return structuredClone(this.estado.familia);
  }

  async euMesmo(): Promise<Membro> {
    const eu = this.estado.membros.find((membro) => membro.id === this.estado.euId);
    if (!eu) throw new ErroRepositorio("sem_permissao", "Você não faz parte desta família.");
    return structuredClone(eu);
  }

  async membros(): Promise<Membro[]> {
    return ordenarPor(structuredClone(this.estado.membros), (membro) => membro.apelido);
  }

  async categorias(): Promise<Categoria[]> {
    return ordenarPor(structuredClone(this.estado.categorias), (categoria) => categoria.nome);
  }

  async contas(): Promise<Conta[]> {
    return ordenarPor(structuredClone(this.estado.contas), (conta) => conta.nome);
  }

  async criarConta(nova: NovaConta): Promise<Conta> {
    const dados = validarNovaConta(nova);
    const conta: Conta = {
      id: crypto.randomUUID(),
      nome: dados.nome,
      tipo: dados.tipo,
      donoId: dados.donoId ?? null,
      diaFechamento: dados.diaFechamento ?? null,
      diaVencimento: dados.diaVencimento ?? null,
    };
    this.conferirConta(conta);
    this.estado.contas.push(conta);
    this.salvar();
    return structuredClone(conta);
  }

  async alterarConta(id: string, mudancas: AlteracaoConta): Promise<Conta> {
    const dados = validarAlteracaoConta(mudancas);
    const conta = this.estado.contas.find((item) => item.id === id);
    if (!conta) throw new ErroRepositorio("nao_encontrado", "Conta não encontrada.");
    const alterada: Conta = { ...conta };
    for (const [campo, valor] of Object.entries(dados)) {
      if (valor !== undefined) Object.assign(alterada, { [campo]: valor });
    }
    this.conferirConta(alterada);
    Object.assign(conta, alterada);
    this.salvar();
    return structuredClone(conta);
  }

  async excluirConta(id: string): Promise<void> {
    const indice = this.estado.contas.findIndex((item) => item.id === id);
    if (indice === -1) throw new ErroRepositorio("nao_encontrado", "Conta não encontrada.");
    this.estado.contas.splice(indice, 1);
    // O papel dos "on delete set null" do banco: o que foi pago com ela fica, sem conta
    for (const lancamento of this.estado.lancamentos) {
      if (lancamento.contaId === id) lancamento.contaId = null;
    }
    for (const recorrencia of this.estado.recorrencias) {
      if (recorrencia.contaId === id) recorrencia.contaId = null;
    }
    this.salvar();
  }

  async lancamentosDoMes(mes: string): Promise<Lancamento[]> {
    const { inicio, fimExclusivo } = limitesDoMes(mes);
    return this.estado.lancamentos
      .filter((lancamento) => lancamento.data >= inicio && lancamento.data < fimExclusivo)
      .sort(doMaisRecente)
      .map(semSequencia);
  }

  async lancamentosEntre(inicio: string, fim: string): Promise<Lancamento[]> {
    validarPeriodo(inicio, fim);
    return this.estado.lancamentos
      .filter((lancamento) => lancamento.data >= inicio && lancamento.data <= fim)
      .sort(doMaisRecente)
      .map(semSequencia);
  }

  async criarLancamento(novo: NovoLancamento): Promise<Lancamento> {
    const dados = validarNovoLancamento(novo);
    this.conferirReferencias(dados);
    const lancamento = this.guardar(dados, null);
    this.salvar();
    return semSequencia(lancamento);
  }

  async criarParcelas(parcelas: NovoLancamento[]): Promise<Lancamento[]> {
    const todas = validarParcelas(parcelas);
    for (const dados of todas) this.conferirReferencias(dados);
    const parcelamentoId = crypto.randomUUID();
    const criadas = todas.map((dados, indice) =>
      this.guardar(dados, { parcelamentoId, numero: indice + 1, total: todas.length }),
    );
    this.salvar();
    return criadas.map(semSequencia);
  }

  async alterarParcelas(parcelamentoId: string, mudancas: AlteracaoDasParcelas): Promise<Lancamento[]> {
    const dados = validarAlteracaoDasParcelas(mudancas);
    const parcelas = this.parcelasDa(parcelamentoId);
    for (const parcela of parcelas) this.conferirReferencias(dados, parcela);
    for (const parcela of parcelas) {
      for (const [campo, valor] of Object.entries(dados)) {
        if (valor !== undefined) Object.assign(parcela, { [campo]: valor });
      }
    }
    this.salvar();
    return parcelas.map(semSequencia);
  }

  async excluirParcelas(parcelamentoId: string): Promise<Lancamento[]> {
    const parcelas = this.parcelasDa(parcelamentoId);
    this.estado.lancamentos = this.estado.lancamentos.filter((item) => !parcelas.includes(item));
    this.salvar();
    return parcelas.map(semSequencia);
  }

  async alterarLancamento(id: string, mudancas: AlteracaoLancamento): Promise<Lancamento> {
    const dados = validarAlteracaoLancamento(mudancas);
    const lancamento = this.buscar(id);
    this.conferirReferencias(dados, lancamento);

    for (const [campo, valor] of Object.entries(dados)) {
      if (valor !== undefined) Object.assign(lancamento, { [campo]: valor });
    }
    this.salvar();
    return semSequencia(lancamento);
  }

  async excluirLancamento(id: string): Promise<void> {
    const lancamento = this.buscar(id);
    this.estado.lancamentos.splice(this.estado.lancamentos.indexOf(lancamento), 1);
    this.salvar();
  }

  async convites(): Promise<Convite[]> {
    if (!this.souAdmin()) return [];
    return ordenarPor(structuredClone(this.estado.convites), (convite) => convite.apelido);
  }

  async convidar(novo: NovoConvite): Promise<Convite> {
    const dados = validarNovoConvite(novo);
    this.exigirAdmin();
    if (this.estado.convites.some((convite) => convite.email === dados.email)) {
      throw new ErroRepositorio("invalido", "Já existe um convite para esse e-mail.");
    }
    // Na demo ninguém tem conta: o convite fica pendente, e ninguém recebe nada
    const convite: Convite = {
      id: crypto.randomUUID(),
      email: dados.email,
      apelido: dados.apelido,
      papel: dados.papel ?? "membro",
    };
    this.estado.convites.push(convite);
    this.salvar();
    return structuredClone(convite);
  }

  async cancelarConvite(id: string): Promise<void> {
    this.exigirAdmin();
    const indice = this.estado.convites.findIndex((convite) => convite.id === id);
    if (indice === -1) throw new ErroRepositorio("nao_encontrado", "Convite não encontrado.");
    this.estado.convites.splice(indice, 1);
    this.salvar();
  }

  async removerMembro(id: string): Promise<void> {
    this.exigirAdmin();
    if (id === this.estado.euId) {
      throw new ErroRepositorio("invalido", "Você não pode remover a si mesmo.");
    }
    const indice = this.estado.membros.findIndex((membro) => membro.id === id);
    if (indice === -1) throw new ErroRepositorio("nao_encontrado", "Membro não encontrado.");
    this.estado.membros.splice(indice, 1);
    // O papel dos "on delete set null" do banco
    for (const lancamento of this.estado.lancamentos) {
      if (lancamento.pagoPor === id) lancamento.pagoPor = null;
    }
    for (const conta of this.estado.contas) {
      if (conta.donoId === id) conta.donoId = null;
    }
    for (const recorrencia of this.estado.recorrencias) {
      if (recorrencia.pagoPor === id) recorrencia.pagoPor = null;
    }
    this.salvar();
  }

  async regras(): Promise<Regra[]> {
    return ordenarPor(structuredClone(this.estado.regras), (regra) => regra.termo);
  }

  async salvarRegra(termo: string, categoriaId: string): Promise<Regra> {
    const dados = validarRegra(termo, categoriaId);
    this.conferirReferencias({ categoriaId: dados.categoriaId });
    let regra = this.estado.regras.find((existente) => existente.termo === dados.termo);
    if (regra) regra.categoriaId = dados.categoriaId;
    else {
      regra = { id: crypto.randomUUID(), ...dados };
      this.estado.regras.push(regra);
    }
    this.salvar();
    return structuredClone(regra);
  }

  async recorrencias(): Promise<Recorrencia[]> {
    return ordenarRecorrencias(this.estado.recorrencias.map(semGeracao));
  }

  async criarRecorrencia(nova: NovaRecorrencia): Promise<Recorrencia> {
    const dados = validarNovaRecorrencia(nova);
    this.conferirReferencias(dados);
    const recorrencia: RecorrenciaGuardada = {
      id: crypto.randomUUID(),
      tipo: dados.tipo,
      descricao: dados.descricao,
      valorCentavos: dados.valorCentavos,
      dia: dados.dia,
      categoriaId: dados.categoriaId,
      contaId: dados.contaId ?? null,
      pagoPor: dados.pagoPor ?? null,
      geradaAte: null,
    };
    this.estado.recorrencias.push(recorrencia);
    this.salvar();
    return semGeracao(recorrencia);
  }

  async alterarRecorrencia(id: string, mudancas: AlteracaoRecorrencia): Promise<Recorrencia> {
    const dados = validarAlteracaoRecorrencia(mudancas);
    const recorrencia = this.buscarRecorrencia(id);
    this.conferirReferencias(dados, recorrencia);

    const campos = Object.entries(dados).filter(([, valor]) => valor !== undefined);
    for (const [campo, valor] of campos) Object.assign(recorrencia, { [campo]: valor });
    // O papel do gatilho do banco: o previsto ainda não pago, deste mês em
    // diante, muda junto; o que já foi pago fica como foi pago
    if (campos.length > 0) {
      const inicio = `${mesDe(this.hoje())}-01`;
      for (const lancamento of this.estado.lancamentos) {
        if (lancamento.recorrenciaId !== id || lancamento.status !== "previsto" || lancamento.data < inicio) continue;
        Object.assign(lancamento, {
          tipo: recorrencia.tipo,
          valorCentavos: recorrencia.valorCentavos,
          descricao: recorrencia.descricao,
          categoriaId: recorrencia.categoriaId,
          contaId: recorrencia.contaId,
          pagoPor: recorrencia.pagoPor,
          data: vencimentoNoMes(mesDe(lancamento.data), recorrencia.dia),
        });
      }
    }
    this.salvar();
    return semGeracao(recorrencia);
  }

  async excluirRecorrencia(id: string): Promise<void> {
    const recorrencia = this.buscarRecorrencia(id);
    this.estado.recorrencias.splice(this.estado.recorrencias.indexOf(recorrencia), 1);
    // O papel do gatilho e da FK do banco: os previstos saem; o que foi pago
    // fica, sem a conta fixa
    this.estado.lancamentos = this.estado.lancamentos.filter(
      (lancamento) => !(lancamento.recorrenciaId === id && lancamento.status === "previsto"),
    );
    for (const lancamento of this.estado.lancamentos) {
      if (lancamento.recorrenciaId === id) lancamento.recorrenciaId = null;
    }
    this.salvar();
  }

  async gerarPrevistos(): Promise<number> {
    const mes = mesDe(this.hoje());
    const inicio = `${mes}-01`;
    let criados = 0;
    for (const recorrencia of this.estado.recorrencias) {
      if (recorrencia.geradaAte !== null && recorrencia.geradaAte >= inicio) continue;
      recorrencia.geradaAte = inicio;
      this.estado.lancamentos.push({
        id: crypto.randomUUID(),
        tipo: recorrencia.tipo,
        valorCentavos: recorrencia.valorCentavos,
        data: vencimentoNoMes(mes, recorrencia.dia),
        descricao: recorrencia.descricao,
        categoriaId: recorrencia.categoriaId,
        contaId: recorrencia.contaId,
        pagoPor: recorrencia.pagoPor,
        status: "previsto",
        parcela: null,
        tags: [],
        sequencia: this.estado.proximaSequencia++,
        recorrenciaId: recorrencia.id,
      });
      criados++;
    }
    if (criados > 0) this.salvar();
    return criados;
  }

  async orcamentos(): Promise<Orcamento[]> {
    return ordenarOrcamentos(structuredClone(this.estado.orcamentos));
  }

  async definirOrcamento(categoriaId: string, mes: string, limiteCentavos: number | null): Promise<Orcamento> {
    const dados = validarOrcamento(categoriaId, mes, limiteCentavos);
    // O papel da FK composta com o tipo: categoria de gasto, desta família
    const categoria = this.estado.categorias.find((item) => item.id === dados.categoriaId);
    if (!categoria) throw new ErroRepositorio("invalido", "A categoria não é desta família.");
    if (categoria.tipo !== "despesa") throw new ErroRepositorio("invalido", "Orçamento é só de categoria de gasto.");

    // Um limite por categoria e mês: definir de novo troca
    let orcamento = this.estado.orcamentos.find((item) => item.categoriaId === dados.categoriaId && item.mes === dados.mes);
    if (orcamento) orcamento.limiteCentavos = dados.limiteCentavos;
    else {
      orcamento = { id: crypto.randomUUID(), ...dados };
      this.estado.orcamentos.push(orcamento);
    }
    this.salvar();
    return structuredClone(orcamento);
  }

  async excluirOrcamento(id: string): Promise<void> {
    const indice = this.estado.orcamentos.findIndex((item) => item.id === id);
    if (indice === -1) throw new ErroRepositorio("nao_encontrado", "Limite não encontrado.");
    this.estado.orcamentos.splice(indice, 1);
    this.salvar();
  }

  async metas(): Promise<Meta[]> {
    return ordenarPor(structuredClone(this.estado.metas), (meta) => meta.nome);
  }

  async criarMeta(nova: NovaMeta): Promise<Meta> {
    const dados = validarNovaMeta(nova);
    const meta: Meta = {
      id: crypto.randomUUID(),
      nome: dados.nome,
      alvoCentavos: dados.alvoCentavos,
      porMesCentavos: dados.porMesCentavos,
      desde: dados.desde ?? mesDe(this.hoje()),
    };
    this.conferirMeta(meta);
    this.estado.metas.push(meta);
    this.salvar();
    return structuredClone(meta);
  }

  async alterarMeta(id: string, mudancas: AlteracaoMeta): Promise<Meta> {
    const dados = validarAlteracaoMeta(mudancas);
    const meta = this.buscarMeta(id);
    const alterada: Meta = { ...meta };
    for (const [campo, valor] of Object.entries(dados)) {
      if (valor !== undefined) Object.assign(alterada, { [campo]: valor });
    }
    this.conferirMeta(alterada);
    Object.assign(meta, alterada);
    this.salvar();
    return structuredClone(meta);
  }

  async excluirMeta(id: string): Promise<void> {
    const meta = this.buscarMeta(id);
    this.estado.metas.splice(this.estado.metas.indexOf(meta), 1);
    // O papel do "on delete cascade": o que foi guardado nela sai junto
    this.estado.movimentosDasMetas = this.estado.movimentosDasMetas.filter((movimento) => movimento.metaId !== id);
    this.salvar();
  }

  async movimentosDasMetas(): Promise<MovimentoDaMeta[]> {
    // Do mais recente para o mais antigo; no mesmo dia, o último feito primeiro
    return this.estado.movimentosDasMetas
      .map((movimento, ordem) => ({ movimento, ordem }))
      .sort((a, b) => b.movimento.data.localeCompare(a.movimento.data) || b.ordem - a.ordem)
      .map(({ movimento }) => structuredClone(movimento));
  }

  async movimentarMeta(novo: NovoMovimento): Promise<MovimentoDaMeta> {
    const dados = validarNovoMovimento(novo);
    // O papel da FK composta: a meta é desta família
    if (!this.estado.metas.some((meta) => meta.id === dados.metaId)) {
      throw new ErroRepositorio("invalido", "A meta não é desta família.");
    }
    const movimento: MovimentoDaMeta = { id: crypto.randomUUID(), ...dados };
    this.estado.movimentosDasMetas.push(movimento);
    this.salvar();
    return structuredClone(movimento);
  }

  async excluirMovimento(id: string): Promise<void> {
    const indice = this.estado.movimentosDasMetas.findIndex((movimento) => movimento.id === id);
    if (indice === -1) throw new ErroRepositorio("nao_encontrado", "Movimento não encontrado.");
    this.estado.movimentosDasMetas.splice(indice, 1);
    this.salvar();
  }

  /**
   * Volta tudo à família de exemplo, como se a demo abrisse pela primeira vez.
   * Devolve a função que desfaz: põe de volta o que havia antes.
   */
  restaurarExemplo(): () => void {
    const antes = this.estado;
    this.estado = familiaDeExemplo(this.hoje());
    this.salvar();
    return () => {
      this.estado = antes;
      this.salvar();
    };
  }

  // Na demo não há bot de verdade: o código sai igual ao da família, mas
  // ninguém do outro lado o usa, e nenhum Telegram chega a ser ligado.
  async gerarCodigoTelegram(): Promise<CodigoTelegram> {
    const [sorteio] = crypto.getRandomValues(new Uint32Array(1));
    return {
      codigo: String(sorteio % 1_000_000).padStart(6, "0"),
      expiraEm: new Date(Date.now() + VALIDADE_DO_CODIGO_MS).toISOString(),
    };
  }

  async vinculosTelegram(): Promise<VinculoTelegram[]> {
    return [];
  }

  async desvincularTelegram(): Promise<void> {
    throw new ErroRepositorio("nao_encontrado", "Telegram não encontrado.");
  }

  observarLancamentos(aoMudar: () => void): () => void {
    // Um embrulho por chamada: a mesma função observada duas vezes para uma de cada vez
    const avisar = () => aoMudar();
    this.observadores.add(avisar);
    return () => {
      this.observadores.delete(avisar);
    };
  }

  private souAdmin(): boolean {
    return this.estado.membros.some((membro) => membro.id === this.estado.euId && membro.papel === "admin");
  }

  private exigirAdmin(): void {
    if (!this.souAdmin()) throw new ErroRepositorio("sem_permissao", "Só o admin da família faz isso.");
  }

  private buscar(id: string): LancamentoGuardado {
    const lancamento = this.estado.lancamentos.find((item) => item.id === id);
    if (!lancamento) throw new ErroRepositorio("nao_encontrado", "Lançamento não encontrado.");
    return lancamento;
  }

  /** As parcelas da compra, da primeira à última. */
  private parcelasDa(parcelamentoId: string): LancamentoGuardado[] {
    const parcelas = this.estado.lancamentos
      .filter((item) => item.parcela?.parcelamentoId === parcelamentoId)
      .sort((a, b) => a.parcela!.numero - b.parcela!.numero);
    if (parcelas.length === 0) throw new ErroRepositorio("nao_encontrado", "Compra parcelada não encontrada.");
    return parcelas;
  }

  /** Um lançamento novo, já validado e conferido, na lista do que a demo guarda. */
  private guardar(dados: NovoLancamento, parcela: Lancamento["parcela"]): LancamentoGuardado {
    const lancamento: LancamentoGuardado = {
      id: crypto.randomUUID(),
      tipo: dados.tipo,
      valorCentavos: dados.valorCentavos,
      data: dados.data,
      descricao: dados.descricao,
      categoriaId: dados.categoriaId,
      contaId: dados.contaId ?? null,
      pagoPor: dados.pagoPor === undefined ? this.estado.euId : dados.pagoPor,
      status: dados.status ?? "pago",
      parcela,
      tags: dados.tags ?? [],
      sequencia: this.estado.proximaSequencia++,
    };
    this.estado.lancamentos.push(lancamento);
    return lancamento;
  }

  /** O papel das regras do banco numa conta: os dias do cartão, o nome único e o dono da família. */
  private conferirConta(conta: Conta): void {
    conferirDiasDaConta(conta);
    if (this.estado.contas.some((item) => item.id !== conta.id && item.nome === conta.nome)) {
      throw new ErroRepositorio("invalido", "Já existe uma conta com esse nome.");
    }
    if (conta.donoId !== null && !this.estado.membros.some((membro) => membro.id === conta.donoId)) {
      throw new ErroRepositorio("invalido", "Quem usa a conta não é desta família.");
    }
  }

  private buscarMeta(id: string): Meta {
    const meta = this.estado.metas.find((item) => item.id === id);
    if (!meta) throw new ErroRepositorio("nao_encontrado", "Meta não encontrada.");
    return meta;
  }

  /** O papel do `unique` do banco: um nome por família. */
  private conferirMeta(meta: Meta): void {
    if (this.estado.metas.some((item) => item.id !== meta.id && item.nome === meta.nome)) {
      throw new ErroRepositorio("invalido", "Já existe uma meta com esse nome.");
    }
  }

  private buscarRecorrencia(id: string): RecorrenciaGuardada {
    const recorrencia = this.estado.recorrencias.find((item) => item.id === id);
    if (!recorrencia) throw new ErroRepositorio("nao_encontrado", "Conta fixa não encontrada.");
    return recorrencia;
  }

  /**
   * O papel das FKs compostas do banco: tudo aponta para algo desta família, e
   * a categoria é do tipo do lançamento — o que vale depois da mudança, com o
   * que não mudou vindo do lançamento `atual`.
   */
  private conferirReferencias(
    dados: Pick<AlteracaoLancamento, "tipo" | "categoriaId" | "contaId" | "pagoPor">,
    atual?: Pick<Lancamento, "tipo" | "categoriaId">,
  ): void {
    const { categorias, contas, membros } = this.estado;
    if (dados.categoriaId !== undefined && !categorias.some((item) => item.id === dados.categoriaId)) {
      throw new ErroRepositorio("invalido", "A categoria não é desta família.");
    }
    if (dados.contaId != null && !contas.some((item) => item.id === dados.contaId)) {
      throw new ErroRepositorio("invalido", "A conta não é desta família.");
    }
    if (dados.pagoPor != null && !membros.some((item) => item.id === dados.pagoPor)) {
      throw new ErroRepositorio("invalido", "Quem pagou não é desta família.");
    }
    const tipo = dados.tipo ?? atual?.tipo;
    const categoria = categorias.find((item) => item.id === (dados.categoriaId ?? atual?.categoriaId));
    if (tipo !== undefined && categoria && categoria.tipo !== tipo) {
      throw new ErroRepositorio("invalido", "A categoria não é do tipo do lançamento.");
    }
  }

  private salvar(): void {
    try {
      this.armazenamento?.setItem(CHAVE_DEMO, JSON.stringify(this.estado));
    } catch {
      // Sem espaço ou armazenamento bloqueado: a demo segue funcionando em memória
    }
  }
}
