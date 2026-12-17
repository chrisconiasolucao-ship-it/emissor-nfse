import { NextResponse } from "next/server";
import { ipDe, logSeguranca } from "@/lib/auditoria/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOMES: Record<string, string> = { declaracao: "declaracao", recibo: "recibo", maed: "notificacao-maed", darf_maed: "darf-maed", das: "das" };

/**
 * PDFs do TEU DAS que a Receita devolveu (declaração, recibo, MAED, DAS): a linha é lida com a sessão (RLS:
 * quem vê a empresa e tem o DAS ligado), o arquivo sai do bucket privado "das" e o download fica no log de segurança.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const qual = new URL(req.url).searchParams.get("a") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !NOMES[qual]) return NextResponse.json({ erro: "arquivo inválido" }, { status: 400 });
  const db = await supabaseServidor();
  const { data: u } = await db.auth.getUser();
  if (!u.user) return NextResponse.json({ erro: "faça login" }, { status: 401 });
  const { data } = await db.from("das_declaracao").select("id, empresa_id, competencia, numero_declaracao, arquivos").eq("id", id).maybeSingle();
  const caminho = (data?.arquivos as Record<string, string> | null)?.[qual];
  if (!data || !caminho) return NextResponse.json({ erro: "arquivo não encontrado" }, { status: 404 });
  const admin = supabaseAdmin();
  const { data: blob, error } = await admin.storage.from("das").download(caminho);
  if (error || !blob) return NextResponse.json({ erro: "arquivo não encontrado no armazenamento" }, { status: 404 });
  await logSeguranca(admin, { evento: "download_documento", usuarioId: u.user.id, email: u.user.email, ip: ipDe(req.headers), empresaId: String(data.empresa_id), alvo: `das_declaracao:${data.id}`, detalhe: { tipo: qual } });
  const nome = `${NOMES[qual]}-${String(data.competencia).slice(0, 7)}${data.numero_declaracao ? `-${data.numero_declaracao}` : ""}.pdf`;
  return new NextResponse(new Uint8Array(await blob.arrayBuffer()), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${nome}"`, "cache-control": "no-store" },
  });
}
