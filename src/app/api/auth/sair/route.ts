import { NextResponse } from "next/server";
import { COOKIE_EMPRESA } from "@/lib/empresa-atual";
import { supabaseServidor } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sair: encerra a sessão, esquece a empresa aberta e volta para a tela de entrada. POST para o navegador não sair sozinho ao pré-carregar links. */
export async function POST(req: Request) {
  const db = await supabaseServidor();
  await db.auth.signOut();
  const res = NextResponse.redirect(new URL("/login", req.url), 303);
  res.cookies.delete(COOKIE_EMPRESA);
  return res;
}
