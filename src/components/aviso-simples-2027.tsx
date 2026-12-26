import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { INICIO_IBSCBS_SIMPLES_BR, mostraAvisoSimples } from "@/lib/empresa/simples2027";
import { lerPendenciasSimples } from "@/lib/empresa/simples2027-ler";

/** Aviso no painel, a partir de 04/01/2027, enquanto faltar cadastro do IBS/CBS do Simples (pedido do José, 26/12/2026). Some sozinho. */
export async function AvisoSimples2027({ db, empresaId }: { db: SupabaseClient; empresaId: string | null }) {
  if (!mostraAvisoSimples(new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }))) return null;
  // é só um lembrete: se a leitura falhar, o painel abre sem ele
  const r = await lerPendenciasSimples(db, empresaId).catch((e: unknown) => { console.error("aviso Simples 2027:", e); return null; });
  const n = r?.pendentes.length ?? 0;
  if (!n) return null;
  return (
    <div className="msg alerta" role="status">
      <strong>Simples 2027:</strong>{" "}
      {empresaId ? "falta completar o cadastro desta empresa" : n === 1 ? "falta completar o cadastro de 1 empresa" : `falta completar o cadastro de ${n} empresas`}
      {" "}para o IBS e a CBS, que passam a ir na nota do Simples em {INICIO_IBSCBS_SIMPLES_BR}. Até lá, as notas saem normalmente.{" "}
      <Link href="/simples-2027">Ver o que falta</Link>
    </div>
  );
}
