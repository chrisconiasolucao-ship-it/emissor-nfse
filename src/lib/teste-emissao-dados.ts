import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { situacaoDoTeste, type SituacaoTeste } from "./teste-emissao";

export const hojeSP = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

/** Situação do teste grátis da conta. Sem o SQL 0049 (ou com falha), não oferece nada: a oferta nunca derruba a tela. */
export const testeDaConta = cache(async (contaId: string): Promise<SituacaoTeste> => {
  const db = supabaseAdmin();
  const [t, m] = await Promise.all([
    db.from("teste_emissao").select("ate").eq("conta_id", contaId).maybeSingle(),
    db.from("conta_modulo").select("modulo, liberado, ate").eq("conta_id", contaId),
  ]);
  if (t.error || m.error) return { tipo: "nenhuma" };
  return situacaoDoTeste(m.data ?? [], t.data?.ate ?? null, hojeSP());
});
