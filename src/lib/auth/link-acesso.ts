import "server-only";

import { headers } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enviarEmailDoSistema, FalhaNoEnvio, montarEmailAcesso } from "@/lib/envio/acesso";

/** Endereço do próprio sistema, para montar o link do convite (funciona no teste e na produção). */
export async function origem(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Link para a pessoa criar a senha. Usuário novo: convite. Usuário que já existe: link de redefinição.
 * O token sai do Supabase Auth (uso único, validade do "Email OTP expiration" do projeto).
 */
export async function linkDeAcesso(email: string, nome: string, novo: boolean): Promise<{ link: string; usuarioId: string } | { erro: string }> {
  const admin = supabaseAdmin();
  const tipo = novo ? "invite" : "recovery";
  const { data, error } = novo
    ? await admin.auth.admin.generateLink({ type: "invite", email, options: { data: { nome } } })
    : await admin.auth.admin.generateLink({ type: "recovery", email });
  if (error || !data.user || !data.properties?.hashed_token) {
    const msg = error?.message ?? "não gerou o link";
    if (novo && /already|registered|exists/i.test(msg)) {
      // Login que ficou sem conta (convite antigo, pedido apagado): reaproveita com link de senha nova.
      const r = await admin.auth.admin.generateLink({ type: "recovery", email });
      if (r.error || !r.data.user || !r.data.properties?.hashed_token) return { erro: r.error?.message ?? "não gerou o link" };
      const { count } = await admin.from("perfil_usuario").select("usuario_id", { count: "exact", head: true }).eq("usuario_id", r.data.user.id);
      if ((count ?? 0) > 0) return { erro: "Este e-mail já tem acesso ao emissor (em outra conta)." };
      return { link: `${await origem()}/convite?token=${encodeURIComponent(r.data.properties.hashed_token)}&tipo=recovery`, usuarioId: r.data.user.id };
    }
    return { erro: msg };
  }
  return { link: `${await origem()}/convite?token=${encodeURIComponent(data.properties.hashed_token)}&tipo=${tipo}`, usuarioId: data.user.id };
}

/**
 * Manda o link por e-mail para a pessoa. Se o e-mail não estiver configurado ou falhar, devolve o link
 * na mensagem para o dono mandar por WhatsApp. Respostas ao e-mail vão para o dono do produto.
 */
export async function entregarLink(p: { email: string; nome: string; link: string; tipo: "convite" | "nova_senha" | "liberado"; respostaPara: string | null }): Promise<string> {
  const quem = `${p.nome || p.email} (${p.email})`;
  try {
    const id = await enviarEmailDoSistema(p.email, montarEmailAcesso({ nome: p.nome, link: p.link, tipo: p.tipo, validade: "24 horas" }), p.respostaPara);
    if (id !== null && p.tipo === "liberado") return `${quem} recebeu um e-mail avisando que já pode entrar com a senha criada no pedido.`;
    if (id !== null) return `O link para criar a senha foi enviado por e-mail para ${quem}. Se a pessoa não achar, peça para olhar no spam ou mande este link pelo WhatsApp: ${p.link}`;
    if (p.tipo === "liberado") return `O envio de e-mail ainda não está configurado. Avise ${quem} que já pode entrar em ${p.link} com a senha criada no pedido.`;
    return `O envio de e-mail ainda não está configurado. Mande este link para ${quem} pelo WhatsApp: ${p.link}`;
  } catch (e) {
    const motivo = e instanceof FalhaNoEnvio ? e.message : (e as Error).message;
    if (p.tipo === "liberado") return `Não consegui enviar o e-mail (${motivo}). Avise ${quem} que já pode entrar em ${p.link} com a senha criada no pedido.`;
    return `Não consegui enviar o e-mail (${motivo}). Mande este link para ${quem} pelo WhatsApp: ${p.link}`;
  }
}
