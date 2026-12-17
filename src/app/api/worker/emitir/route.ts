import { NextResponse } from "next/server";
import { segredoDoWorkerConfere } from "@/lib/auth/sessao";
import { config } from "@/lib/config";
import { rodarWorkerEmitir } from "@/lib/fila/rodar-emitir";
import { baseUrl } from "@/lib/envio/arquivos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Chamado pelo pg_cron a cada minuto (AT-008). Um worker por vez (worker_lease). */
export async function POST(req: Request) {
  const c = config();
  if (!segredoDoWorkerConfere(req.headers.get("x-worker-secret"), c.WORKER_SECRET)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }
  const r = await rodarWorkerEmitir(baseUrl(req.headers));
  if ("erro" in r) return NextResponse.json({ erro: r.erro }, { status: 500 });
  return NextResponse.json(r);
}
