import { NextResponse, type NextRequest } from "next/server";
import { gerarModeloPlanilha } from "@/lib/importacao/modelo-planilha";
import { gerarModeloClientes } from "@/lib/importacao/planilha-clientes";
import { supabaseServidor } from "@/lib/supabase/server";

export const runtime = "nodejs";

/** Modelo da planilha completa (padrão) ou da planilha simples de clientes (?tipo=clientes). */
export async function GET(req: NextRequest) {
  const db = await supabaseServidor();
  const { data } = await db.auth.getUser();
  if (!data.user) return NextResponse.json({ erro: "faça login" }, { status: 401 });
  const clientes = req.nextUrl.searchParams.get("tipo") === "clientes";
  const arquivo = clientes ? await gerarModeloClientes() : await gerarModeloPlanilha();
  return new NextResponse(new Uint8Array(arquivo), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${clientes ? "modelo-clientes.xlsx" : "modelo-notas.xlsx"}"`,
    },
  });
}
