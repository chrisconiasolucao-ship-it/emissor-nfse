import "server-only";
import { randomUUID } from "node:crypto";
import { config } from "@/lib/config";
import { portasSupabase } from "@/lib/fila/portas-supabase";
import { rodarFila } from "@/lib/fila/worker";
import { avisarRejeitadas, enviarEmailsRecorrentes, rodarRecorrentes } from "@/lib/recorrentes/gerar";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type ResultadoWorkerEmitir =
  | { erro: string }
  | { ocupado: true }
  | { recorrentes: { criadas: number; erros: number } | null; processadas: number; resultados: unknown[] };

/**
 * Uma rodada do worker de emissão (AT-008): recorrentes da hora, depois a fila. Um worker por vez (worker_lease).
 * Usado pela rota /api/worker/emitir (pg_cron) e pelo disparo logo após o clique, que roda aqui mesmo, sem
 * chamar a rota pela internet (a prévia da Vercel tem proteção e recusava a chamada; aí quem emitia era o robô
 * do ambiente de teste, com o código do main).
 */
export async function rodarWorkerEmitir(base: string): Promise<ResultadoWorkerEmitir> {
  const c = config();
  const db = supabaseAdmin();
  const dono = randomUUID();
  const segundos = Math.ceil(c.WORKER_BUDGET_MS / 1000) + 10;
  const { data: pegou, error } = await db.rpc("fn_adquirir_lease", { p_nome: "emitir", p_segundos: segundos, p_dono: dono });
  if (error) return { erro: error.message };
  if (!pegou) return { ocupado: true };
  const inicio = Date.now();
  try {
    // notas recorrentes agendadas (0035): cria as do horário que chegou e manda por e-mail as já autorizadas.
    // Falha aqui não pode parar a fila.
    let recorrentes: { criadas: number; erros: number } | null = null;
    try {
      recorrentes = await rodarRecorrentes(db, new Date());
      await enviarEmailsRecorrentes(db, base);
    } catch (e) {
      console.error(JSON.stringify({ worker: "emitir", passo: "recorrentes", erro: e instanceof Error ? e.message : String(e) }));
    }
    const resultados = await rodarFila(portasSupabase(db, dono), Math.max(10_000, c.WORKER_BUDGET_MS - (Date.now() - inicio)));
    await avisarRejeitadas(db, resultados.map((r) => ({ nota: r.nota, resultado: r.resultado }))).catch((e) =>
      console.error(JSON.stringify({ worker: "emitir", passo: "avisar_rejeitadas", erro: e instanceof Error ? e.message : String(e) })),
    );
    console.info(JSON.stringify({ worker: "emitir", dono, recorrentes, processadas: resultados.length, resultados }));
    return { recorrentes, processadas: resultados.length, resultados };
  } finally {
    await db.rpc("fn_liberar_lease", { p_nome: "emitir", p_dono: dono });
  }
}
