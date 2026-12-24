import "server-only";
import { JUROS_MES, MULTA_ATRASO } from "./regras";
import { config } from "@/lib/config";

/**
 * Cliente da API do Asaas (https://docs.asaas.com), por fetch. O pagamento acontece na página do Asaas:
 * nenhum dado de cartão passa pelo Teu Emissor.
 */
export class ErroAsaas extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
    this.name = "ErroAsaas";
  }
}

export type Asaas = { url: string; chave: string };

/**
 * A chave diz o ambiente ($aact_prod_ ou $aact_hmlg_) e precisa combinar com o do sistema:
 * o site de teste nunca cobra de verdade, e o de produção não aceita pagamento de mentira.
 */
export function ambienteAsaas(chave: string | undefined, nfseAmbiente: "restrita" | "producao"): Asaas {
  if (!chave) throw new ErroAsaas("Falta ligar o Asaas: cadastre ASAAS_API_KEY na Vercel e faça Redeploy.");
  const real = chave.startsWith("$aact_prod_");
  if (!real && !chave.startsWith("$aact_hmlg_")) throw new ErroAsaas("A ASAAS_API_KEY está incompleta: ela começa com $aact_prod_ (real) ou $aact_hmlg_ (teste).");
  if (real !== (nfseAmbiente === "producao")) {
    throw new ErroAsaas(real ? "Este é o site de teste: use a chave de teste do Asaas ($aact_hmlg_)." : "Este é o site real: use a chave de produção do Asaas ($aact_prod_).");
  }
  return { chave, url: real ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3" };
}

export const asaas = (): Asaas => ambienteAsaas(config().ASAAS_API_KEY, config().NFSE_AMBIENTE);

async function chamar<T>(a: Asaas, metodo: "GET" | "POST" | "PUT" | "DELETE", caminho: string, corpo: unknown, f: typeof fetch): Promise<T> {
  let r: Response;
  try {
    r = await f(`${a.url}${caminho}`, {
      method: metodo,
      headers: { access_token: a.chave, "User-Agent": "TeuEmissor", Accept: "application/json", ...(corpo ? { "Content-Type": "application/json" } : {}) },
      ...(corpo ? { body: JSON.stringify(corpo) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ErroAsaas("O Asaas não respondeu. Tente de novo em alguns minutos.");
  }
  const j = (await r.json().catch(() => null)) as (T & { errors?: { description?: string }[] }) | null;
  if (r.status === 401) throw new ErroAsaas("O Asaas recusou a chave (ASAAS_API_KEY). Confira se ela está ativa em Integrações › Chaves de API.", 401);
  if (!r.ok || !j) {
    const motivo = j?.errors?.map((e) => e.description).filter(Boolean).join(" ");
    throw new ErroAsaas(motivo ? `O Asaas recusou: ${motivo}` : `O Asaas devolveu erro ${r.status}.`, r.status);
  }
  return j;
}

type Lista<T> = { data: T[]; hasMore?: boolean };
export type PagamentoAsaas = {
  id: string; status: string; value: number; dueDate: string; deleted?: boolean;
  paymentDate?: string | null; clientPaymentDate?: string | null; confirmedDate?: string | null; invoiceUrl?: string | null;
};
export type Pagador = { nome: string; documento: string; email: string; telefone: string | null };

/** Celular (11 dígitos) vai em mobilePhone; fixo, em phone. */
export function corpoCliente(p: Pagador, ref: string) {
  const fone = (p.telefone ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return { name: p.nome, cpfCnpj: p.documento, email: p.email, externalReference: ref, ...(fone.length === 11 ? { mobilePhone: fone } : fone.length === 10 ? { phone: fone } : {}) };
}

/** Procura antes de criar, pela nossa referência: tentar de novo depois de uma falha não duplica. */
export async function garantirCliente(a: Asaas, p: Pagador, ref: string, f: typeof fetch = fetch): Promise<string> {
  const ja = await chamar<Lista<{ id: string; deleted?: boolean }>>(a, "GET", `/customers?externalReference=${encodeURIComponent(ref)}`, null, f);
  const achado = ja.data.find((c) => !c.deleted);
  if (achado) return achado.id;
  return (await chamar<{ id: string }>(a, "POST", "/customers", corpoCliente(p, ref), f)).id;
}

/** Assinatura já criada com a nossa referência (0045: cobranca.id), se houver. */
export async function buscarAssinatura(a: Asaas, ref: string, f: typeof fetch = fetch): Promise<string | null> {
  const ja = await chamar<Lista<{ id: string; deleted?: boolean }>>(a, "GET", `/subscriptions?externalReference=${encodeURIComponent(ref)}`, null, f);
  return ja.data.find((s) => !s.deleted)?.id ?? null;
}

/** Mensal, com multa e juros no atraso; o cliente escolhe Pix, boleto ou cartão. O Pix Automático é oferecido sozinho se a conta Asaas puder. */
export async function garantirAssinatura(a: Asaas, d: { clienteId: string; valor: string; vencimento: string; descricao: string }, ref: string, f: typeof fetch = fetch): Promise<string> {
  const achada = await buscarAssinatura(a, ref, f);
  if (achada) return achada;
  return (await chamar<{ id: string }>(a, "POST", "/subscriptions", {
    customer: d.clienteId, billingType: "UNDEFINED", value: Number(d.valor), nextDueDate: d.vencimento, cycle: "MONTHLY", description: d.descricao, externalReference: ref,
    fine: { value: MULTA_ATRASO, type: "PERCENTAGE" }, interest: { value: JUROS_MES },
  }, f)).id;
}

export async function mudarValorAssinatura(a: Asaas, id: string, valor: string, incluirGeradas: boolean, f: typeof fetch = fetch): Promise<void> {
  await chamar(a, "PUT", `/subscriptions/${encodeURIComponent(id)}`, { value: Number(valor), updatePendingPayments: incluirGeradas }, f);
}

/** Encerra a assinatura; o Asaas também remove as cobranças em aberto e atrasadas dela. Já removida conta como feito. */
export async function encerrarAssinatura(a: Asaas, id: string, f: typeof fetch = fetch): Promise<void> {
  try {
    await chamar(a, "DELETE", `/subscriptions/${encodeURIComponent(id)}`, null, f);
  } catch (e) {
    if (!(e instanceof ErroAsaas && e.status === 404)) throw e;
  }
}

export async function pagamentosDaAssinatura(a: Asaas, id: string, f: typeof fetch = fetch): Promise<PagamentoAsaas[]> {
  const todos: PagamentoAsaas[] = [];
  for (let offset = 0; ; offset += 100) {
    const p = await chamar<Lista<PagamentoAsaas>>(a, "GET", `/subscriptions/${encodeURIComponent(id)}/payments?limit=100&offset=${offset}`, null, f);
    todos.push(...p.data);
    if (!p.hasMore || p.data.length === 0) return todos;
  }
}
