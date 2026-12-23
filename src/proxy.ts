// Next 16 renomeou "middleware" para "proxy" (o DESIGN previa src/middleware.ts).
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_MODULO, modulosDoCaminho } from "@/lib/modulos";

/** Exige sessão em tudo, menos login, cadastro (pedir acesso), convite (criar senha), imagens públicas (logo da tela de entrada) rotas dos workers e o aviso do Asaas (que conferem o segredo). */
export async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (lista) => {
        for (const c of lista) req.cookies.set(c.name, c.value);
        res = NextResponse.next({ request: req });
        for (const c of lista) res.cookies.set(c.name, c.value, c.options);
      },
    },
  });
  const { data } = await db.auth.getUser();
  if (!data.user) {
    if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ erro: "faça login" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  // Tela de um módulo que a conta não tem (0029): nem digitando o endereço. Sem a função no banco
  // (SQL ainda não rodado), vale só o emissor, como antes dos módulos. Telas da busca no ADN e do
  // baixar em lote abrem com o emissor ou com o TEU BUSCA ADN (0034).
  const modulos = modulosDoCaminho(req.nextUrl.pathname);
  if (modulos) {
    let libera = false;
    for (const m of modulos) {
      const { data: tem, error } = await db.rpc("fn_tenho_modulo", { p_modulo: m });
      libera = error ? m === "emissor" : tem === true;
      if (libera) break;
    }
    if (!libera) {
      if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ erro: "módulo não liberado para a sua conta" }, { status: 403 });
      const url = req.nextUrl.clone();
      url.pathname = "/inicio";
      url.search = `?sem=${modulos[0]}`;
      return NextResponse.redirect(url);
    }
    // lembra o módulo em uso para o menu das telas de todos (empresas, avisos)
    if (modulos.length === 1 && !req.nextUrl.pathname.startsWith("/api/")) res.cookies.set(COOKIE_MODULO, modulos[0]!, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  }
  return res;
}

export const config = {
  matcher: ["/((?!login|convite|cadastro|esqueci|api/auth/login|api/worker/|api/asaas/webhook|n/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico|mp4)$).*)"],
};
