import { NextResponse } from "next/server";
import { ipDe, logSeguranca } from "@/lib/auditoria/audit";
import { baixarBoleto, COLUNAS_BOLETO, nomeDoBoleto, type BoletoLinha } from "@/lib/boletos/guardar";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Download do PDF do boleto: lido com a sessão (RLS decide), SHA-256 conferido e log de segurança gravado. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ erro: "boleto inválido" }, { status: 400 });
  const db = await supabaseServidor();
  const { data: u } = await db.auth.getUser();
  if (!u.user) return NextResponse.json({ erro: "faça login" }, { status: 401 });
  const { data } = await db.from("boleto").select(COLUNAS_BOLETO).eq("id", id).maybeSingle();
  const b = data as BoletoLinha | null;
  if (!b) return NextResponse.json({ erro: "boleto não encontrado" }, { status: 404 });
  const admin = supabaseAdmin();
  let pdf: Buffer;
  try {
    pdf = await baixarBoleto(admin, b);
  } catch (e) {
    return NextResponse.json({ erro: (e as Error).message }, { status: 409 });
  }
  await logSeguranca(admin, { evento: "download_documento", usuarioId: u.user.id, email: u.user.email, ip: ipDe(req.headers), empresaId: b.empresa_id, alvo: `boleto:${b.id}`, detalhe: { tipo: "boleto" } });
  const inline = new URL(req.url).searchParams.get("ver") === "1";
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `${inline ? "inline" : "attachment"}; filename="${nomeDoBoleto(b, 0, 1)}"`, "cache-control": "no-store" },
  });
}
