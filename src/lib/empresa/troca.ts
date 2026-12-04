import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Troca de escritório (0037): depois de cadastrar uma empresa (ou mudar o CNPJ), abre um pedido para cada
 * outra conta que já tem o mesmo CNPJ. Devolve quantos pedidos abriu. Falha aqui não desfaz o cadastro.
 */
export async function abrirTrocaEscritorio(empresaId: string): Promise<number> {
  const { data, error } = await supabaseAdmin().rpc("fn_abrir_troca_escritorio", { p_empresa_id: empresaId });
  if (error) {
    console.error("troca de escritório", error.message);
    return 0;
  }
  return Number(data ?? 0);
}

/** O escritório antigo desativou a empresa: todo pedido aberto contra ela é concluído a favor do novo. */
export async function concluirTrocasDaOrigem(empresaId: string, como: "desativada" | "liberada", quem: string): Promise<void> {
  const admin = supabaseAdmin();
  const { data } = await admin.from("troca_escritorio").select("id").eq("empresa_origem_id", empresaId).in("situacao", ["pendente", "contestada"]);
  for (const t of data ?? []) {
    await admin.rpc("fn_concluir_troca_escritorio", { p_troca_id: t.id, p_como: como, p_quem: quem });
  }
}

export const dataBR = (d: string | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
