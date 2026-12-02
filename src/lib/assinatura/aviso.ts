import "server-only";
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { enviarEmailDoSistema } from "@/lib/envio/acesso";
import { rotuloPeriodo } from "@/lib/relatorios/calculos";

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function enderecoDoSistema(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Avisa por e-mail quem pediu o faturamento assinado quando o pedido é assinado ou recusado.
 * Sem e-mail configurado no sistema (Resend ou Gmail), não manda nada: o resultado aparece na tela.
 */
export async function avisarPedidoAssinado(admin: SupabaseClient, pedidoId: string): Promise<void> {
  const { data: p } = await admin.from("pedido_assinatura").select("competencia_de, competencia_ate, situacao, motivo, pedido_por, empresa_id, decidido_por").eq("id", pedidoId).maybeSingle();
  if (!p || (p.situacao !== "assinado" && p.situacao !== "recusado")) return;
  if (p.decidido_por === p.pedido_por) return; // quem pediu já viu o resultado na hora
  const [{ data: quem }, { data: emp }] = await Promise.all([
    admin.from("perfil_usuario").select("email, nome").eq("usuario_id", p.pedido_por).maybeSingle(),
    admin.from("empresa").select("razao_social").eq("id", p.empresa_id).maybeSingle(),
  ]);
  if (!quem?.email) return;
  const link = `${await enderecoDoSistema()}/relatorios/assinados`;
  const primeiro = String(quem.nome ?? "").trim().split(/\s+/)[0] || "olá";
  const empresa = String(emp?.razao_social ?? "sua empresa");
  const assinado = p.situacao === "assinado";
  const per = rotuloPeriodo(String(p.competencia_de), String(p.competencia_ate)).replace(/^ano /, "");
  const assunto = assinado ? `Faturamento ${per} assinado · ${empresa}` : `Pedido de faturamento ${per} recusado · ${empresa}`;
  const corpo = assinado
    ? `O faturamento de ${per} da ${empresa} já está assinado digitalmente. Baixe o PDF pelo botão abaixo.`
    : `O escritório recusou o pedido do faturamento de ${per} da ${empresa}. Motivo: ${p.motivo ?? "não informado"}.`;
  const texto = [`Olá, ${primeiro}!`, "", corpo, "", link, "", "Teu Emissor"].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#F5FAF9;font-family:Arial,Helvetica,sans-serif;color:#13294B">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:28px"><tr><td>
<p style="font-size:18px;font-weight:bold;margin:0 0 16px">Olá, ${esc(primeiro)}!</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 24px">${esc(corpo)}</p>
<p style="margin:0"><a href="${esc(link)}" style="display:inline-block;background:#0F7A6C;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px">Abrir Faturamento assinado</a></p>
</td></tr></table></body></html>`;
  await enviarEmailDoSistema(String(quem.email), { assunto, html, texto });
}
