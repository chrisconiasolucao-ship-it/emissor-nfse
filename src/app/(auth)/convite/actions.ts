"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { supabaseServidor } from "@/lib/supabase/server";

export type EstadoConvite = { erro?: string };

const schema = z.object({
  token: z.string().min(10).max(500),
  tipo: z.enum(["invite", "recovery"]),
  senha: z.string().min(8, "a senha precisa de pelo menos 8 caracteres").max(200),
  confirmacao: z.string(),
}).refine((d) => d.senha === d.confirmacao, { message: "as duas senhas não são iguais", path: ["confirmacao"] });

/** Confere a senha antes de usar o token (ele vale uma vez só), entra e grava a senha nova. */
export async function criarSenha(_: EstadoConvite, form: FormData): Promise<EstadoConvite> {
  const r = schema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const db = await supabaseServidor();
  const v = await db.auth.verifyOtp({ token_hash: r.data.token, type: r.data.tipo });
  if (v.error || !v.data.user) return { erro: "Este link já foi usado ou venceu. Peça um link novo para quem liberou o seu acesso." };
  const u = await db.auth.updateUser({ password: r.data.senha });
  if (u.error) return { erro: `Não foi possível gravar a senha: ${u.error.message}` };
  redirect("/painel");
}
