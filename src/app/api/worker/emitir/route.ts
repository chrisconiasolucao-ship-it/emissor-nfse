import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { segredoDoWorkerConfere } from "@/lib/auth/sessao";
import { config } from "@/lib/config";
import { portasSupabase } from "@/lib/fila/portas-supabase";
import { rodarFila } from "@/lib/fila/worker";
import { baseUrl } from "@/lib/envio/arquivos";
import { avisarRejeitadas, enviarEmailsRecorrentes, rodarRecorrentes } from "@/lib/recorrentes/gerar";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Chamado pelo pg_cron a cada minuto (AT-008). Um worker por vez (worker_lease). */
export async function POST(req: Request) {
  const c = config();
  if (!segredoDoWorkerConfere(req.headers.get("x-worker-secret"), c.WORKER_SECRET)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }
  const db = supabaseAdmin();
  const dono = randomUUID();
  const segundos = Math.ceil(c.WORKER_BUDGET_MS / 1000) + 10;
  const { data: pegou, error } = await db.rpc("fn_adquirir_lease", { p_nome: "emitir", p_segundos: segundos, p_dono: dono });
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  if (!pegou) return NextResponse.json({ ocupado: true });
  const inicio = Date.now();
  try {
    // notas recorrentes agendadas (0035): cria as do horário que chegou e manda por e-mail as já autorizadas.
    // Falha aqui não pode parar a fila.
    let recorrentes: { criadas: number; erros: number } | null = null;
    try {
      recorrentes = await rodarRecorrentes(db, new Date());
      await enviarEmailsRecorrentes(db, baseUrl(req.headers));
    } catch (e) {
      console.error(JSON.stringify({ worker: "emitir", passo: "recorrentes", erro: e instanceof Error ? e.message : String(e) }));
    }
    const resultados = await rodarFila(portasSupabase(db, dono), Math.max(10_000, c.WORKER_BUDGET_MS - (Date.now() - inicio)));
    await avisarRejeitadas(db, resultados.map((r) => ({ nota: r.nota, resultado: r.resultado }))).catch((e) =>
      console.error(JSON.stringify({ worker: "emitir", passo: "avisar_rejeitadas", erro: e instanceof Error ? e.message : String(e) })),
    );
    console.info(JSON.stringify({ worker: "emitir", dono, recorrentes, processadas: resultados.length, resultados }));
    return NextResponse.json({ recorrentes, processadas: resultados.length, resultados });
  } finally {
    await db.rpc("fn_liberar_lease", { p_nome: "emitir", p_dono: dono });
  }
}
