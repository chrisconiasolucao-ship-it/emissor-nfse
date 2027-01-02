import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { chaveMestra, decifrarTexto, type Cifrado } from "@/lib/crypto/cert-vault";
import { matrizDe, montarDeclaracao, valoresDoCalculo } from "@/lib/das/pgdas2027";
import type { CredencialReceita } from "@/lib/das/receita-integra";
import { carregarApuracao } from "./dados";

const CAMPOS_TELA = "documento_autor, client_id, valido_ate, ultimo_teste_em, ultimo_teste_ok, atualizado_em";
const CAMPOS_SEGREDO = "documento_autor, client_id, client_secret_cripto";
type Segredo = { documento_autor: string; client_id: string; client_secret_cripto: unknown };
export type SituacaoCredencial = { documento_autor: string; client_id: string; valido_ate: string | null; ultimo_teste_em: string | null; ultimo_teste_ok: boolean | null; atualizado_em: string };
export type EmpresaDaCredencial = { cnpj: string; contaId: string };

/** Tabela ainda não criada neste banco (falta rodar o SQL). */
const semTabela = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";

function abrir(data: Segredo): CredencialReceita {
  return {
    documentoAutor: String(data.documento_autor),
    clientId: String(data.client_id),
    clientSecret: decifrarTexto(data.client_secret_cripto as Cifrado, chaveMestra(config().CERT_MASTER_KEY)),
  };
}

/** Credencial da Receita do escritório, já decifrada (só no servidor, na hora de chamar a API). */
export async function credencialDaConta(admin: SupabaseClient, contaId: string): Promise<CredencialReceita | null> {
  const { data, error } = await admin.from("receita_credencial").select(CAMPOS_SEGREDO).eq("conta_id", contaId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? abrir(data as Segredo) : null;
}

/** Credencial da própria empresa (matriz e filiais usam a mesma), já decifrada. Sem o SQL 0048, não existe. */
export async function credencialPropria(admin: SupabaseClient, empresa: EmpresaDaCredencial): Promise<CredencialReceita | null> {
  const { data, error } = await admin.from("receita_credencial_empresa").select(CAMPOS_SEGREDO)
    .eq("conta_id", empresa.contaId).eq("cnpj_base", empresa.cnpj.slice(0, 8)).maybeSingle();
  if (error && !semTabela(error)) throw new Error(error.message);
  return data ? abrir(data as Segredo) : null;
}

/** A que vale para a empresa: a dela, se tiver (não precisa de procuração); senão, a do escritório. */
export async function credencialDaEmpresa(admin: SupabaseClient, empresa: EmpresaDaCredencial): Promise<CredencialReceita | null> {
  return (await credencialPropria(admin, empresa)) ?? (await credencialDaConta(admin, empresa.contaId));
}

/** Situação da credencial do escritório para a tela (sem o segredo). */
export async function situacaoCredencial(admin: SupabaseClient, contaId: string) {
  const { data, error } = await admin.from("receita_credencial").select(CAMPOS_TELA).eq("conta_id", contaId).maybeSingle();
  return { semSql: Boolean(error), credencial: data as SituacaoCredencial | null };
}

/** Situação da credencial da própria empresa para a tela (sem o segredo). */
export async function situacaoPropria(admin: SupabaseClient, empresa: EmpresaDaCredencial) {
  const { data, error } = await admin.from("receita_credencial_empresa").select(CAMPOS_TELA)
    .eq("conta_id", empresa.contaId).eq("cnpj_base", empresa.cnpj.slice(0, 8)).maybeSingle();
  return { semSql: semTabela(error), erro: Boolean(error) && !semTabela(error), credencial: data as SituacaoCredencial | null };
}

/** CNPJ que declara pela empresa: a matriz do grupo cadastrada na conta (a mesma escolha da declaração). */
export async function cnpjQueDeclara(admin: SupabaseClient, empresa: EmpresaDaCredencial & { id: string }): Promise<{ id: string; cnpj: string }> {
  const { data, error } = await admin.from("empresa").select("id, cnpj, cod_municipio").like("cnpj", `${empresa.cnpj.slice(0, 8)}%`).eq("ativa", true).eq("conta_id", empresa.contaId);
  if (error) throw new Error(error.message);
  const grupo = (data ?? []) as { id: string; cnpj: string; cod_municipio: string | null }[];
  const matriz = matrizDe(grupo);
  return grupo.find((e) => e.cnpj === matriz?.cnpj) ?? { id: empresa.id, cnpj: empresa.cnpj };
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
