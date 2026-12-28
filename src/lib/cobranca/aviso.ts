import "server-only";
import { eEscritorio, type Perfil } from "@/lib/auth/permissoes";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { avisoMensalidade, type AvisoMensalidade, type Fatura, type RegraCobranca } from "./regras";

type LinhaCobranca = RegraCobranca & { tipo: string; cobranca_fatura: Fatura[] };
const COLUNAS = "tipo, situacao, trava_atraso, tolerancia_dias, prazo_ate, cobranca_fatura(asaas_id, situacao, valor, vencimento, pago_em, link)";

/**
 * Aviso da mensalidade para quem está na tela: a da empresa aberta ou, se ela não paga a própria, a do escritório.
 * Quando quem paga é o escritório, o usuário da empresa só fica sabendo se a emissão parou, sem valor nem link.
 * Sem o SQL 0045 (ou com falha), não mostra nada: aviso nunca derruba a tela.
 */
export async function avisoDaMensalidade(perfil: Perfil, empresaId: string | null, hoje: string): Promise<(AvisoMensalidade & { tipoCobranca: string; podeVerValor: boolean }) | null> {
  const db = supabaseAdmin();
  let c: LinhaCobranca | null = null;
  if (empresaId) {
    const { data } = await db.from("cobranca_empresa").select(`cobranca(${COLUNAS})`).eq("empresa_id", empresaId).maybeSingle();
    c = (data as unknown as { cobranca: LinhaCobranca | null } | null)?.cobranca ?? null;
  }
  // sem mensalidade própria, vale a do escritório da conta (0046)
  if (!c && (empresaId || eEscritorio(perfil))) {
    const { data } = await db.from("cobranca").select(COLUNAS).eq("conta_id", perfil.contaId).eq("tipo", "escritorio").eq("situacao", "ativa").maybeSingle();
    c = (data as unknown as LinhaCobranca | null) ?? null;
  }
  if (!c) return null;
  const a = avisoMensalidade(c, c.cobranca_fatura ?? [], hoje);
  if (!a) return null;
  const podeVerValor = eEscritorio(perfil) || (c.tipo === "empresa" && perfil.papel === "cliente_admin");
  if (!podeVerValor && a.tipo !== "travada") return null;
  return { ...a, ...(podeVerValor ? {} : { link: null }), tipoCobranca: c.tipo, podeVerValor };
}
