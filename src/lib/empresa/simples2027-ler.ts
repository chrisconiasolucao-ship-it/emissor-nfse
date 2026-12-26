import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { todas } from "@/lib/supabase/todas";
import { pendenciasSimples, type Pendencia, type ServicoSimples } from "./simples2027";

export type EmpresaPendente = { id: string; razao_social: string; cnpj: string; regime: string; cativ_sn: string | null; pendencia: Pendencia };

/** ME/EPP ativas que o usuário enxerga (RLS) e o que falta no cadastro de cada uma. empresaId: só aquela. */
export async function lerPendenciasSimples(db: SupabaseClient, empresaId: string | null): Promise<{ total: number; pendentes: EmpresaPendente[] }> {
  type Emp = Omit<EmpresaPendente, "pendencia">;
  const [empresas, servicos] = await Promise.all([
    todas<Emp>((a, b) => {
      const q = db.from("empresa").select("id, razao_social, cnpj, regime, cativ_sn").in("regime", ["ME", "EPP"]).eq("ativa", true).is("emissao_encerrada_em", null);
      return (empresaId ? q.eq("id", empresaId) : q).order("razao_social").order("id").range(a, b);
    }),
    todas<ServicoSimples>((a, b) => {
      const q = db.from("servico").select("id, empresa_id, nome, descricao, codigo_tributacao_nacional, codigo_nbs, cclasstrib, cind_op, cativ_sn").eq("ativo", true);
      return (empresaId ? q.eq("empresa_id", empresaId) : q).order("empresa_id").order("id").range(a, b);
    }),
  ]);
  const p = pendenciasSimples(empresas, servicos);
  return { total: empresas.length, pendentes: empresas.flatMap((e) => { const pendencia = p.get(e.id); return pendencia ? [{ ...e, pendencia }] : []; }) };
}
