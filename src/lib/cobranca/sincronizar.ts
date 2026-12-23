import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { asaas, pagamentosDaAssinatura, type Asaas, type PagamentoAsaas } from "./asaas";

export function linhaFatura(cobrancaId: string, p: PagamentoAsaas) {
  return {
    asaas_id: p.id,
    cobranca_id: cobrancaId,
    situacao: p.deleted ? "DELETED" : p.status,
    valor: p.value,
    vencimento: p.dueDate,
    pago_em: p.clientPaymentDate ?? p.paymentDate ?? p.confirmedDate ?? null,
    link: p.invoiceUrl ?? null,
    atualizado_em: new Date().toISOString(),
  };
}

/**
 * Copia do Asaas a situação de todas as faturas da assinatura. É o único caminho que grava pagamento:
 * o aviso do Asaas só manda conferir, então aviso repetido, fora de ordem ou falso não muda nada errado.
 */
export async function sincronizarCobranca(db: SupabaseClient, c: { id: string; asaas_assinatura_id: string }, a: Asaas = asaas()): Promise<number> {
  const ps = await pagamentosDaAssinatura(a, c.asaas_assinatura_id);
  if (ps.length) {
    const { error } = await db.from("cobranca_fatura").upsert(ps.map((p) => linhaFatura(c.id, p)), { onConflict: "asaas_id" });
    if (error) throw new Error(error.message);
  }
  // fatura que saiu da lista do Asaas foi removida lá: não pode continuar contando como atraso
  const { data: guardadas, error: e1 } = await db.from("cobranca_fatura").select("asaas_id").eq("cobranca_id", c.id).neq("situacao", "DELETED");
  if (e1) throw new Error(e1.message);
  const vivas = new Set(ps.map((p) => p.id));
  const sumiram = (guardadas ?? []).map((g) => String(g.asaas_id)).filter((id) => !vivas.has(id));
  if (sumiram.length) {
    const { error } = await db.from("cobranca_fatura").update({ situacao: "DELETED", atualizado_em: new Date().toISOString() }).in("asaas_id", sumiram);
    if (error) throw new Error(error.message);
  }
  const { error: e2 } = await db.from("cobranca").update({ conferida_em: new Date().toISOString() }).eq("id", c.id);
  if (e2) throw new Error(e2.message);
  return ps.length;
}

/** Rotina diária: confere todas as cobranças valendo, caso algum aviso do Asaas tenha se perdido. */
export async function sincronizarTodas(db: SupabaseClient, prazoMs = 60_000): Promise<{ conferidas: number; falhas: number }> {
  const fim = Date.now() + prazoMs;
  const { data, error } = await db.from("cobranca").select("id, asaas_assinatura_id").eq("situacao", "ativa").order("conferida_em", { nullsFirst: true });
  if (error) throw new Error(error.message);
  let conferidas = 0, falhas = 0;
  for (const c of data ?? []) {
    if (Date.now() > fim) break;
    try {
      await sincronizarCobranca(db, c as { id: string; asaas_assinatura_id: string });
      conferidas++;
    } catch (e) {
      falhas++;
      console.error(JSON.stringify({ acao: "conferir_cobranca", cobranca: c.id, erro: String(e) }));
    }
  }
  return { conferidas, falhas };
}
