"use server";

import { revalidatePath } from "next/cache";
import { perfilAtual } from "@/lib/auth/sessao";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { NOVIDADES } from "./lista";

/**
 * Marca as novidades como vistas pelo usuário logado. Grava em app_metadata (só o servidor altera),
 * guardando apenas ids que existem na lista.
 */
export async function marcarNovidadesVistas(ids: string[]): Promise<void> {
  const perfil = await perfilAtual();
  const validos = new Set(NOVIDADES.map((n) => n.id));
  const vistas = new Set([...perfil.novidadesVistas, ...ids.filter((i) => validos.has(i))]);
  await supabaseAdmin().auth.admin.updateUserById(perfil.usuarioId, { app_metadata: { novidades_vistas: [...vistas] } });
  revalidatePath("/", "layout");
}
