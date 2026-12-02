import { z } from "zod";
import { FORMA_DA_TAG, MAXIMO_DE_TAGS, TAMANHO_DA_TAG, normalizarTag } from "@/lib/tags";
import {
  ErroRepositorio,
  type AlteracaoConta,
  type AlteracaoDasParcelas,
  type AlteracaoLancamento,
  type AlteracaoMeta,
  type AlteracaoRecorrencia,
  type Conta,
  type NovaConta,
  type NovaMeta,
  type NovaRecorrencia,
  type NovoConvite,
  type NovoLancamento,
  type NovoMovimento,
} from "./repositorio";

// O Zod testa se pode usar `new Function` para validar mais rápido. A CSP do
// app não deixa, e o navegador registra a tentativa como violação mesmo com
// o erro tratado. Sem o atalho, a validação é a mesma — e a CSP fica limpa.
z.config({ jitless: true });

/**
 * As tags de um lançamento: normalizadas ("#Viagem Praia" → "viagem-praia"),
 * sem repetir e até dez — o mesmo que o `check` do banco exige.
 */
const esquemaTags = z
  .array(z.string().transform(normalizarTag))
  .transform((tags) => [...new Set(tags)])
  .pipe(z.array(z.string().min(1).max(TAMANHO_DA_TAG).regex(FORMA_DA_TAG)).max(MAXIMO_DE_TAGS));

/**
 * As regras de um lançamento, as mesmas do banco (os `check` da migração).
 *
 * No modo família elas adiantam o erro antes da ida ao servidor — quem garante
 * de verdade é o banco. Na demo, que não tem banco, são elas que garantem.
 */
const esquemaNovoLancamento = z.strictObject({
  tipo: z.enum(["despesa", "receita"]),
  valorCentavos: z.number().int().min(1).max(1_000_000_000),
  // z.iso.date() conhece o calendário: recusa 2026-02-30 e aceita 2028-02-29
  data: z.iso.date(),
  descricao: z.string().trim().min(1).max(120),
  categoriaId: z.uuid(),
  contaId: z.uuid().nullable().optional(),
  pagoPor: z.uuid().nullable().optional(),
  status: z.enum(["previsto", "pago"]).optional(),
  tags: esquemaTags.optional(),
});

const esquemaAlteracaoLancamento = esquemaNovoLancamento.partial();

// O que muda junto em todas as parcelas de uma compra
const esquemaAlteracaoDasParcelas = esquemaNovoLancamento.pick({
  descricao: true,
  categoriaId: true,
  contaId: true,
  pagoPor: true,
  tags: true,
}).partial();

/** De 2 a 48 parcelas, como o `check` do banco. */
const esquemaParcelas = z.array(esquemaNovoLancamento).min(2).max(48);

/** As regras de uma conta, as do banco: o cartão tem os dois dias; as outras, nenhum. */
const dia = z.number().int().min(1).max(31).nullable().optional();
const esquemaNovaConta = z.strictObject({
  nome: z.string().trim().min(1).max(40),
  tipo: z.enum(["conta", "cartao", "dinheiro"]),
  donoId: z.uuid().nullable().optional(),
  diaFechamento: dia,
  diaVencimento: dia,
});

const esquemaAlteracaoConta = esquemaNovaConta.partial();

/** As regras de uma conta fixa: as mesmas do lançamento, mais o dia do vencimento. */
const esquemaNovaRecorrencia = z.strictObject({
  tipo: z.enum(["despesa", "receita"]),
  descricao: z.string().trim().min(1).max(120),
  valorCentavos: z.number().int().min(1).max(1_000_000_000),
  dia: z.number().int().min(1).max(31),
  categoriaId: z.uuid(),
  contaId: z.uuid().nullable().optional(),
  pagoPor: z.uuid().nullable().optional(),
});

const esquemaAlteracaoRecorrencia = esquemaNovaRecorrencia.partial();

const esquemaMes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** As regras de um limite, as do banco: categoria, mês e valor (ou nulo, que tira o limite). */
const esquemaOrcamento = z.strictObject({
  categoriaId: z.uuid(),
  mes: esquemaMes,
  limiteCentavos: z.number().int().min(1).max(1_000_000_000).nullable(),
});

/** As regras de uma meta de economia, as do banco. */
const esquemaNovaMeta = z.strictObject({
  nome: z.string().trim().min(1).max(60),
  alvoCentavos: z.number().int().min(1).max(1_000_000_000),
  porMesCentavos: z.number().int().min(1).max(1_000_000_000),
  desde: esquemaMes.optional(),
});

const esquemaAlteracaoMeta = esquemaNovaMeta.omit({ desde: true }).partial();

/** Guardou (positivo) ou tirou (negativo): nunca zero, como o `check` do banco. */
const esquemaNovoMovimento = z.strictObject({
  metaId: z.uuid(),
  data: z.iso.date(),
  valorCentavos: z
    .number()
    .int()
    .min(-1_000_000_000)
    .max(1_000_000_000)
    .refine((valor) => valor !== 0, "O valor não pode ser zero."),
});

/** "  iFood " → "ifood"; "Seu  Zé" → "seu ze": é assim que a regra é guardada e comparada. */
export function normalizarTermo(termo: string): string {
  return termo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const esquemaRegra = z.strictObject({
  termo: z.string().transform(normalizarTermo).pipe(z.string().min(1).max(60)),
  categoriaId: z.uuid(),
});

// O e-mail é normalizado antes de validar: é assim que o banco guarda e compara.
const esquemaNovoConvite = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  apelido: z.string().trim().min(1).max(40),
  papel: z.enum(["admin", "membro"]).optional(),
});

function validar<T>(esquema: z.ZodType<T>, valor: unknown, oQue: string): T {
  const resultado = esquema.safeParse(valor);
  if (!resultado.success) {
    const campos = resultado.error.issues.map((issue) => issue.path.join(".") || oQue).join(", ");
    throw new ErroRepositorio("invalido", `${oQue} inválido (${campos}).`, { cause: resultado.error });
  }
  return resultado.data;
}

export function validarNovoLancamento(novo: NovoLancamento): NovoLancamento {
  return validar(esquemaNovoLancamento, novo, "Lançamento");
}

export function validarAlteracaoLancamento(mudancas: AlteracaoLancamento): AlteracaoLancamento {
  return validar(esquemaAlteracaoLancamento, mudancas, "Alteração");
}

export function validarAlteracaoDasParcelas(mudancas: AlteracaoDasParcelas): AlteracaoDasParcelas {
  return validar(esquemaAlteracaoDasParcelas, mudancas, "Alteração");
}

export function validarParcelas(parcelas: NovoLancamento[]): NovoLancamento[] {
  return validar(esquemaParcelas, parcelas, "Parcelas");
}

export function validarNovaConta(nova: NovaConta): NovaConta {
  const dados = validar(esquemaNovaConta, nova, "Conta");
  conferirDiasDaConta(dados);
  return dados;
}

/** Só os campos; os dias do cartão se conferem com a conta inteira (`conferirDiasDaConta`). */
export function validarAlteracaoConta(mudancas: AlteracaoConta): AlteracaoConta {
  return validar(esquemaAlteracaoConta, mudancas, "Alteração");
}

/** O `check` do banco: fechamento e vencimento são obrigatórios no cartão e proibidos no resto. */
export function conferirDiasDaConta(conta: Pick<Conta, "tipo"> & Pick<NovaConta, "diaFechamento" | "diaVencimento">): void {
  const temDias = conta.diaFechamento != null && conta.diaVencimento != null;
  const semDias = conta.diaFechamento == null && conta.diaVencimento == null;
  if (conta.tipo === "cartao" ? !temDias : !semDias) {
    throw new ErroRepositorio(
      "invalido",
      conta.tipo === "cartao"
        ? "O cartão precisa do dia em que a fatura fecha e do dia em que vence."
        : "Só o cartão tem dia de fechamento e de vencimento.",
    );
  }
}

export function validarNovaRecorrencia(nova: NovaRecorrencia): NovaRecorrencia {
  return validar(esquemaNovaRecorrencia, nova, "Conta fixa");
}

export function validarAlteracaoRecorrencia(mudancas: AlteracaoRecorrencia): AlteracaoRecorrencia {
  return validar(esquemaAlteracaoRecorrencia, mudancas, "Alteração");
}

export function validarRegra(termo: string, categoriaId: string): { termo: string; categoriaId: string } {
  return validar(esquemaRegra, { termo, categoriaId }, "Regra");
}

export function validarNovoConvite(novo: NovoConvite): NovoConvite {
  return validar(esquemaNovoConvite, novo, "Convite");
}

export function validarOrcamento(
  categoriaId: string,
  mes: string,
  limiteCentavos: number | null,
): { categoriaId: string; mes: string; limiteCentavos: number | null } {
  return validar(esquemaOrcamento, { categoriaId, mes, limiteCentavos }, "Limite");
}

export function validarNovaMeta(nova: NovaMeta): NovaMeta {
  return validar(esquemaNovaMeta, nova, "Meta");
}

export function validarAlteracaoMeta(mudancas: AlteracaoMeta): AlteracaoMeta {
  return validar(esquemaAlteracaoMeta, mudancas, "Alteração");
}

export function validarNovoMovimento(novo: NovoMovimento): NovoMovimento {
  return validar(esquemaNovoMovimento, novo, "Movimento");
}

/** Dois dias `AAAA-MM-DD`, o primeiro até o segundo: o período que se pede ao repositório. */
export function validarPeriodo(inicio: string, fim: string): void {
  validar(z.object({ inicio: z.iso.date(), fim: z.iso.date() }), { inicio, fim }, "Período");
  if (inicio > fim) throw new ErroRepositorio("invalido", "Período inválido (o início vem depois do fim).");
}

/** Primeiro dia do mês e primeiro dia do mês seguinte (exclusivo), em `AAAA-MM-DD`. */
export function limitesDoMes(mes: string): { inicio: string; fimExclusivo: string } {
  validar(esquemaMes, mes, "Mês");
  const [ano, numero] = mes.split("-").map(Number);
  const [anoSeguinte, mesSeguinte] = numero === 12 ? [ano + 1, 1] : [ano, numero + 1];
  return {
    inicio: `${mes}-01`,
    fimExclusivo: `${anoSeguinte}-${String(mesSeguinte).padStart(2, "0")}-01`,
  };
}
