"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { auditar, ipDe } from "@/lib/auditoria/audit";
import { enviarEmailDoSistema, montarEmailAcesso } from "@/lib/envio/acesso";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type EstadoEsqueci = { erro?: string; ok?: boolean };

const LIMITE_POR_IP_HORA = 5;

async function origem(h: Headers): Promise<string> {
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : "";
}

/**
 * "Esqueci a senha" / "o link venceu": a própria pessoa pede um link novo por e-mail.
 * Só manda para quem já tem acesso liberado; a resposta é sempre a mesma, para não revelar quem tem cadastro.
 */
export async function pedirNovaSenha(_: EstadoEsqueci, form: FormData): Promise<EstadoEsqueci> {
  const r = z.email("e-mail inválido").safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!r.success) return { erro: "Informe um e-mail válido." };
  const email = r.data;
  const h = await headers();
  const ip = ipDe(h);
  const admin = supabaseAdmin();
  if (ip) {
    const desde = new Date(Date.now() - 3_600_000).toISOString();
    const { count } = await admin.from("auditoria").select("id", { count: "exact", head: true })
      .eq("acao", "pedir_nova_senha").eq("origem_ip", ip).gte("quando", desde);
    if ((count ?? 0) >= LIMITE_POR_IP_HORA) return { erro: "Muitos pedidos seguidos. Tente de novo daqui a uma hora." };
  }
  await auditar(admin, { empresaId: null, acao: "pedir_nova_senha", entidade: "acesso", entidadeId: null, depois: { email }, ip });
  const { data: p } = await admin.from("perfil_usuario").select("usuario_id, nome").eq("email", email).eq("ativo", true).limit(1).maybeSingle();
  if (!p) return { ok: true };
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  if (error || !data.properties?.hashed_token) return { ok: true };
  const link = `${await origem(h)}/convite?token=${encodeURIComponent(data.properties.hashed_token)}&tipo=recovery`;
  try {
    const id = await enviarEmailDoSistema(email, montarEmailAcesso({ nome: p.nome ?? "", link, tipo: "nova_senha", validade: "24 horas" }));
    if (id === null) return { erro: "O envio de e-mail ainda não está configurado. Peça um link novo para quem liberou o seu acesso." };
  } catch {
    return { erro: "Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos." };
  }
  return { ok: true };
}
