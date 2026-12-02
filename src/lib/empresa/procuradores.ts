import type { SupabaseClient } from "@supabase/supabase-js";

export type Procurador = { id: string; apelido: string | null; titular: string; cnpj_titular: string | null; cpf_titular: string | null; valido_ate: string };

const COLUNAS = "id, apelido, titular, cnpj_titular, cpf_titular, valido_ate";

/** Coluna ainda não existe no banco (0033 não rodado): o Postgres responde 42703. */
const semColuna = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42703" || /finalidade/i.test(e.message ?? ""));

/**
 * Certificados de procurador ativos da conta, só os de emitir nota. Com o SQL 0033 a tabela também guarda
 * o certificado do contador (assinar relatórios), que fica de fora; sem o 0033 todos são de procurador.
 */
export async function procuradoresAtivos(db: SupabaseClient, contaId?: string): Promise<Procurador[]> {
  const consulta = (comFinalidade: boolean) => {
    let q = db.from("certificado_conta").select(COLUNAS).eq("ativo", true);
    if (contaId) q = q.eq("conta_id", contaId);
    if (comFinalidade) q = q.eq("finalidade", "procurador");
    return q.order("titular");
  };
  let { data, error } = await consulta(true);
  if (semColuna(error)) ({ data, error } = await consulta(false));
  if (error) throw new Error(error.message);
  return (data ?? []) as Procurador[];
}

/** Um procurador da conta, ativo, de emitir nota e ainda válido; ou o motivo de não servir. */
export async function procuradorParaEmitir(db: SupabaseClient, id: string, contaId: string): Promise<Procurador | { erro: string }> {
  const consulta = (comFinalidade: boolean) => {
    let q = db.from("certificado_conta").select(COLUNAS).eq("id", id).eq("conta_id", contaId).eq("ativo", true);
    if (comFinalidade) q = q.eq("finalidade", "procurador");
    return q.maybeSingle();
  };
  let { data, error } = await consulta(true);
  if (semColuna(error)) ({ data, error } = await consulta(false));
  if (error) return { erro: error.message };
  if (!data) return { erro: "Certificado de procurador não encontrado nesta conta." };
  if (new Date(data.valido_ate).getTime() <= Date.now()) return { erro: "Este certificado de procurador está vencido." };
  return data as Procurador;
}
