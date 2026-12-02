import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { auditar, ipDe, logSeguranca } from "@/lib/auditoria/audit";
import { AssinaturaIndisponivel, montarFaturamentoAssinado, podeAssinarPelaConta } from "@/lib/assinatura/faturamento";
import { perfilAtual } from "@/lib/auth/sessao";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const texto = (msg: string, status: number) =>
  new NextResponse(msg, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/**
 * Escritório: baixa o faturamento do ano já assinado (empresa + contador), na hora, sem pedido.
 * O pedido com aprovação existe só para o cliente (Relatórios › Faturamento assinado).
 */
export async function GET(req: Request) {
  const db = await supabaseServidor();
  const { data: u } = await db.auth.getUser();
  if (!u.user) return texto("Faça login.", 401);
  const perfil = await perfilAtual();
  const url = new URL(req.url);
  const empresaId = url.searchParams.get("empresa") ?? "";
  const ano = Number(url.searchParams.get("ano"));
  if (!/^[0-9a-f-]{36}$/i.test(empresaId) || !podeAssinarPelaConta(perfil, empresaId)) return texto("Só o escritório da empresa gera o faturamento assinado direto.", 403);
  if (!Number.isInteger(ano) || ano < 2020 || ano > 2100) return texto("Ano inválido.", 400);
  const admin = supabaseAdmin();
  try {
    const r = await montarFaturamentoAssinado(db, admin, perfil, { empresa_id: empresaId, conta_id: perfil.contaId, ano });
    const sha256 = createHash("sha256").update(r.pdf).digest("hex");
    const ip = ipDe(req.headers);
    await logSeguranca(admin, { evento: "uso_certificado", usuarioId: perfil.usuarioId, email: perfil.email, ip, empresaId, alvo: `faturamento_assinado:${ano}`, detalhe: { relatorio: "faturamento", ano, sha256 } }).catch(() => null);
    await auditar(admin, { empresaId, acao: "assinar_relatorio", entidade: "empresa", entidadeId: empresaId, depois: { ano, sha256, assinaturas: r.assinaturas, direto: true }, quem: perfil.usuarioId, ip }).catch(() => null);
    return new NextResponse(Buffer.from(r.pdf) as unknown as BodyInit, {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="faturamento-${ano}-assinado.pdf"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof AssinaturaIndisponivel) return texto(e.message, 409);
    return texto(`Não foi possível assinar: ${e instanceof Error ? e.message : String(e)}`, 500);
  }
}
