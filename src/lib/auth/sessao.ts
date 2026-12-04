import "server-only";
import { timingSafeEqual } from "node:crypto";
import { redirect } from "next/navigation";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import { modulosValendo, type Modulo } from "@/lib/modulos";
import type { Perfil } from "./permissoes";

/** Perfil do usuário logado, lido com a sessão dele (RLS). Sem sessão ou perfil inativo ⇒ login. */
export const perfilAtual = cache(async (): Promise<Perfil & { email: string | null; nome: string | null; criadoEm: string | null; novidadesVistas: string[] }> => {
  const db = await supabaseServidor();
  const { data: u } = await db.auth.getUser();
  if (!u.user) redirect("/login");
  const { data } = await db.from("perfil_usuario").select("usuario_id, papel, empresa_id, ativo, email, nome, conta_id").eq("usuario_id", u.user.id).maybeSingle();
  if (!data || !data.ativo) redirect("/login?motivo=perfil");
  const { data: conta } = await db.from("conta").select("situacao, cortesia_ate").eq("id", data.conta_id).maybeSingle();
  if (!conta || conta.situacao === "encerrada") redirect("/login?motivo=conta");
  const escritorio = data.papel === "escritorio_admin" || data.papel === "escritorio_operador";
  // RLS já devolve só as empresas da conta (inclusive desativadas)
  const empresas = escritorio ? ((await db.from("empresa").select("id").eq("conta_id", data.conta_id)).data ?? []).map((e) => String(e.id)) : [];
  // módulos da conta (0029); sem a tabela ainda (SQL não rodado), fica só o emissor, como antes
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const mods = await db.from("conta_modulo").select("modulo, liberado, ate").eq("conta_id", data.conta_id);
  const modulos: Modulo[] = mods.error ? ["emissor"] : modulosValendo(mods.data ?? [], hoje);
  const { data: dono } = await supabaseAdmin().from("dono_produto").select("usuario_id").eq("usuario_id", data.usuario_id).maybeSingle();
  return {
    dono: Boolean(dono),
    conta: { situacao: conta.situacao, cortesiaAte: conta.cortesia_ate },
    modulos,
    usuarioId: data.usuario_id, papel: data.papel, empresaId: data.empresa_id, ativo: data.ativo, email: data.email, nome: data.nome,
    contaId: data.conta_id, empresasDaConta: empresas,
    // janela de novidades (04/12/2026): ids já vistos ficam no app_metadata do Auth
    criadoEm: u.user.created_at ?? null,
    novidadesVistas: Array.isArray(u.user.app_metadata?.novidades_vistas) ? (u.user.app_metadata.novidades_vistas as unknown[]).map(String) : [],
  };
});

/** Rotas chamadas pelo pg_cron: segredo no cabeçalho, comparado em tempo constante. */
export function segredoDoWorkerConfere(recebido: string | null, esperado: string): boolean {
  if (!recebido) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}
