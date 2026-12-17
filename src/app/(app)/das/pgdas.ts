import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { chaveMestra, decifrarTexto, type Cifrado } from "@/lib/crypto/cert-vault";
import { montarDeclaracao, valoresDoCalculo } from "@/lib/das/pgdas2027";
import type { CredencialReceita } from "@/lib/das/receita-integra";
import { carregarApuracao } from "./dados";

/** Credencial da Receita da conta, já decifrada (só no servidor, na hora de chamar a API). */
export async function credencialDaConta(admin: SupabaseClient, contaId: string): Promise<CredencialReceita | null> {
  const { data } = await admin.from("receita_credencial").select("documento_autor, client_id, client_secret_cripto").eq("conta_id", contaId).maybeSingle();
  if (!data) return null;
  const c = config();
  return {
    documentoAutor: String(data.documento_autor),
    clientId: String(data.client_id),
    clientSecret: decifrarTexto(data.client_secret_cripto as Cifrado, chaveMestra(c.CERT_MASTER_KEY)),
  };
}

/** Situação da credencial para a tela (sem o segredo). */
export async function situacaoCredencial(admin: SupabaseClient, contaId: string) {
  const { data, error } = await admin.from("receita_credencial").select("documento_autor, client_id, valido_ate, ultimo_teste_em, ultimo_teste_ok, atualizado_em").eq("conta_id", contaId).maybeSingle();
  return { semSql: Boolean(error), credencial: data as null | { documento_autor: string; client_id: string; valido_ate: string | null; ultimo_teste_em: string | null; ultimo_teste_ok: boolean | null; atualizado_em: string } };
}

/** Já existe declaração transmitida para o mês (no sistema)? Então a próxima é retificadora. */
export async function jaTransmitida(db: SupabaseClient, cnpjContribuinte: string, competencia: string) {
  const { data } = await db.from("das_declaracao").select("id, numero_declaracao, transmitida_em").eq("cnpj_contribuinte", cnpjContribuinte)
    .eq("competencia", competencia).eq("operacao", "transmissao").eq("situacao", "ok").order("criado_em", { ascending: false }).limit(1);
  return data?.[0] ?? null;
}

/**
 * Declaração do mês pronta para a API: monta pelas notas e pelo histórico (o mesmo da Prévia do DAS)
 * e junta os valores do nosso cálculo, para comparar com os da Receita.
 */
export async function declaracaoDoMes(db: SupabaseClient, empresa: { id: string; cnpj: string; contaId?: string }, competencia: string, opcoes: { tipo: 1 | 2; primeiroPeriodo: boolean }) {
  const ap = await carregarApuracao(db, empresa, competencia);
  const d = montarDeclaracao({
    competencia,
    estabs: ap.estabs.map((e) => ({ cnpj: String(e.cnpj), cod_municipio: (e.cod_municipio as string | null) ?? null })),
    notas: ap.notasDoMes,
    cativEmpresa: (ap.emp?.cativ_sn as string | null) ?? null,
    issFixo: ap.emp?.regime_iss === "sociedade_profissionais",
    tipoDeclaracao: opcoes.tipo,
    primeiroPeriodo: opcoes.primeiroPeriodo,
    historico: ap.doGrupo,
    folhaDoMes: ap.mesApurado?.folha ?? null,
  });
  return { ...d, nossos: valoresDoCalculo(ap.a), apuracao: ap.a, incompleto: ap.a.incompleto };
}
