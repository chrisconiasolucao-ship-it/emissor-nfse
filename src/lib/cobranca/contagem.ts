import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Empresas (de todas as contas) ativas com alguma nota emitida pelo sistema (0046). */
export async function empresasQueEmitem(db: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await db.rpc("fn_empresas_que_emitem").limit(10_000);
  if (error) throw new Error(`Não deu para contar as empresas que emitem. O SQL 0046_faixas_cobranca.sql já foi rodado? (${error.message})`);
  return new Set((data as { empresa_id: string }[]).map((x) => x.empresa_id));
}

/** As que contam na faixa do escritório: emitem e não pagam a própria mensalidade. */
export async function empresasQueContam(db: SupabaseClient, contaId: string): Promise<string[]> {
  const [emitem, minhas, proprias] = await Promise.all([
    empresasQueEmitem(db),
    db.from("empresa").select("id").eq("conta_id", contaId),
    db.from("cobranca_empresa").select("empresa_id, cobranca!inner(tipo, conta_id)").eq("cobranca.conta_id", contaId).eq("cobranca.tipo", "empresa"),
  ]);
  if (minhas.error || proprias.error) throw new Error((minhas.error ?? proprias.error)!.message);
  const fora = new Set((proprias.data ?? []).map((x) => String(x.empresa_id)));
  return (minhas.data ?? []).map((x) => String(x.id)).filter((id) => emitem.has(id) && !fora.has(id));
}
