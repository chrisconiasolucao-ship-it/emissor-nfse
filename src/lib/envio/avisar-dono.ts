import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enviarEmailDoSistema } from "./acesso";

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** E-mail para o dono do produto (ex.: conta começou o teste ou assinou). Falhar aqui nunca desfaz o que foi feito. */
export async function avisarDono(assunto: string, linhas: string[]): Promise<void> {
  try {
    const db = supabaseAdmin();
    const { data: donos } = await db.from("dono_produto").select("usuario_id");
    const { data: pessoas } = await db.from("perfil_usuario").select("email").in("usuario_id", (donos ?? []).map((d) => d.usuario_id)).eq("ativo", true);
    const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#13294B;font-size:15px;line-height:1.5">${linhas.map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join("")}</body></html>`;
    for (const p of pessoas ?? []) if (p.email) await enviarEmailDoSistema(p.email, { assunto, html, texto: linhas.join("\n\n") });
  } catch (e) {
    console.error(JSON.stringify({ acao: "avisar_dono", assunto, erro: String(e) }));
  }
}
