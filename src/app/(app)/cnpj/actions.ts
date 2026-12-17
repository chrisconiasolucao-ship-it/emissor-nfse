"use server";

import { perfilAtual } from "@/lib/auth/sessao";
import { completarEndereco, consultarCnpj, preenchimentoDoCnpj, type PreenchimentoCnpj } from "@/lib/empresa/consulta-cnpj";
import { cnpjValido, cpfValido } from "@/lib/importacao/planilha";
import { supabaseServidor } from "@/lib/supabase/server";

/**
 * Busca os dados públicos do CNPJ (BrasilAPI e, se ela falhar, as outras bases abertas da Receita) para
 * preencher um cadastro. Nada é gravado: o usuário confere e edita antes de salvar. Sem chave nem configuração.
 */
export async function buscarDadosCnpj(cnpj: string): Promise<{ erro: string } | { dados: PreenchimentoCnpj }> {
  await perfilAtual();
  const c = String(cnpj ?? "").replace(/\D/g, "");
  if (!cnpjValido(c)) return { erro: "CNPJ inválido." };
  try {
    return { dados: await completarEndereco(c, preenchimentoDoCnpj(await consultarCnpj(c, fetch, 6_000))) };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "A consulta do CNPJ não respondeu. Preencha à mão." };
  }
}

/**
 * CPF não tem consulta pública gratuita. Procura o CPF nos tomadores que este usuário já enxerga (todas as empresas
 * do escritório, inclusive os vindos das notas do ADN; a RLS limita) e devolve o cadastro mais recente para preencher.
 */
export async function buscarDadosCpf(cpf: string): Promise<{ erro: string } | { dados: PreenchimentoCnpj; empresa: string } | { nada: true }> {
  await perfilAtual();
  const c = String(cpf ?? "").replace(/\D/g, "");
  if (!cpfValido(c)) return { erro: "CPF inválido: confira os números." };
  const db = await supabaseServidor();
  const { data } = await db
    .from("tomador")
    .select("nome, email, telefone, cep, cod_municipio, logradouro, numero, complemento, bairro, empresa:empresa(razao_social)")
    .eq("tipo_documento", "CPF")
    .eq("documento", c)
    .order("atualizado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return { nada: true };
  const s = (v: unknown) => (v == null ? "" : String(v));
  return {
    empresa: s((data.empresa as unknown as { razao_social?: string } | null)?.razao_social),
    dados: {
      razao_social: s(data.nome), nome_fantasia: "", email: s(data.email), telefone: s(data.telefone), cep: s(data.cep),
      cod_municipio: s(data.cod_municipio), logradouro: s(data.logradouro), numero: s(data.numero), complemento: s(data.complemento),
      bairro: s(data.bairro), regime: "", tributacao: "", aviso: null,
    },
  };
}
