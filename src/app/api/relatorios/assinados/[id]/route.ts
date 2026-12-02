import { NextResponse } from "next/server";
import { logSeguranca, ipDe } from "@/lib/auditoria/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PDF do faturamento assinado. O pedido é lido com a sessão (RLS decide quem vê); o arquivo, pelo servidor. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const db = await supabaseServidor();
  const { data: u } = await db.auth.getUser();
  if (!u.user) return NextResponse.json({ erro: "faça login" }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ erro: "pedido não existe" }, { status: 404 });
  const { data: p } = await db.from("pedido_assinatura").select("empresa_id, competencia_de, competencia_ate, situacao, storage_path").eq("id", id).maybeSingle();
  if (!p || p.situacao !== "assinado" || !p.storage_path) return NextResponse.json({ erro: "PDF assinado não encontrado" }, { status: 404 });
  const arq = await supabaseAdmin().storage.from("documentos").download(String(p.storage_path));
  if (arq.error || !arq.data) return NextResponse.json({ erro: "não baixou o arquivo" }, { status: 500 });
  await logSeguranca(supabaseAdmin(), { evento: "download_documento", usuarioId: u.user.id, email: u.user.email ?? null, ip: ipDe(req.headers), empresaId: String(p.empresa_id), alvo: `pedido_assinatura:${id}` }).catch(() => null);
  return new NextResponse(Buffer.from(await arq.data.arrayBuffer()) as unknown as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="faturamento-${p.competencia_de}-a-${p.competencia_ate}-assinado.pdf"`,
      "cache-control": "no-store",
    },
  });
}
