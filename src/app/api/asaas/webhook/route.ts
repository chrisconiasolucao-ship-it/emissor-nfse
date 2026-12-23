import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { sincronizarCobranca } from "@/lib/cobranca/sincronizar";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function confere(recebido: string | null, esperado: string | undefined): boolean {
  if (!recebido || !esperado) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Aviso do Asaas (cobrança criada, paga, vencida, removida, estornada). O conteúdo só diz qual assinatura mudou:
 * a situação é lida de novo no Asaas. Cobrança que não é do Teu Emissor responde 200 e é ignorada.
 * Falha nossa responde 500, e o Asaas manda de novo.
 */
export async function POST(req: Request) {
  if (!confere(req.headers.get("asaas-access-token"), config().ASAAS_WEBHOOK_TOKEN)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }
  const corpo = (await req.json().catch(() => null)) as { event?: unknown; payment?: { subscription?: unknown } } | null;
  const assinatura = corpo?.payment?.subscription;
  if (typeof assinatura !== "string" || !assinatura) return NextResponse.json({ ok: true, ignorado: true });
  const db = supabaseAdmin();
  try {
    const { data: c, error } = await db.from("cobranca").select("id, asaas_assinatura_id").eq("asaas_assinatura_id", assinatura).eq("situacao", "ativa").maybeSingle();
    if (error) throw new Error(error.message);
    if (!c) return NextResponse.json({ ok: true, ignorado: true });
    await sincronizarCobranca(db, c as { id: string; asaas_assinatura_id: string });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(JSON.stringify({ rota: "asaas/webhook", evento: String(corpo?.event ?? ""), erro: String(e) }));
    return NextResponse.json({ erro: "não processado" }, { status: 500 });
  }
}
