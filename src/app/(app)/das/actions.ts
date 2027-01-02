"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditar } from "@/lib/auditoria/audit";
import { exigir, podeGerirEmpresa, temModulo } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { janelaDoRbt12, receitaParaGuardar } from "@/lib/das/apuracao";
import { ExtratoInvalido, lerExtratoPgdas, type ExtratoPgdas } from "@/lib/das/extrato-pgdas";
import { lerValor } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Estado } from "../notas/actions";
import { competenciaAtual } from "@/lib/importacao/repetir-mes";
import { carregarApuracao } from "./dados";

/** As duas telas do TEU DAS mostram os mesmos dados. */
function atualizarTelas() {
  revalidatePath("/das");
  revalidatePath("/das/configuracoes");
}

const competenciaSchema = z.string().regex(/^\d{4}-\d{2}-01$/);

/** Escritório da conta, conta com o TEU DAS e o DAS ligado nesta empresa. */
async function exigirDas(empresaId: string) {
  const perfil = await perfilAtual();
  exigir(podeGerirEmpresa(perfil, empresaId), "Só o escritório altera os dados do DAS.");
  exigir(temModulo(perfil, "das"), "O TEU DAS não está liberado para a sua conta.");
  const admin = supabaseAdmin();
  const { data } = await admin.from("empresa_modulo").select("ligado").eq("empresa_id", empresaId).eq("modulo", "das").maybeSingle();
  exigir(Boolean(data?.ligado), "Ligue o TEU DAS no cadastro desta empresa.");
  return { perfil, admin };
}

function valorOuNulo(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const d = lerValor(s);
  if (d.isNegative()) throw new Error("valor negativo");
  return d.toDecimalPlaces(2).toFixed(2);
}

/** Receitas e folha dos 12 meses antes da competência, digitadas (tela Configurações). Mês em branco fica como estava. */
export async function salvarHistorico(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const competencia = competenciaSchema.parse(form.get("competencia"));
  const { perfil, admin } = await exigirDas(empresaId);
  const linhas = [];
  try {
    for (const c of janelaDoRbt12(competencia)) {
      const receita = valorOuNulo(form.get(`receita_${c}`));
      const folha = valorOuNulo(form.get(`folha_${c}`));
      if (receita === null && folha === null) continue;
      linhas.push({ empresa_id: empresaId, competencia: c, receita: receita ?? "0.00", folha, origem: String(form.get(`origem_${c}`) || "manual"), atualizado_em: new Date().toISOString(), atualizado_por: perfil.usuarioId });
    }
  } catch {
    return { erro: "Confira os valores: use números como 12.345,67." };
  }
  if (linhas.length === 0) return { erro: "Nenhum valor preenchido." };
  const { error } = await admin.from("das_historico").upsert(linhas, { onConflict: "empresa_id,competencia" });
  if (error) return { erro: /das_historico/.test(error.message) ? "Rode antes o SQL 0031_das_historico.sql no banco." : error.message };
  await auditar(admin, { empresaId, acao: "das_historico", entidade: "empresa", entidadeId: empresaId, depois: linhas.map(({ competencia: c, receita, folha }) => ({ c, receita, folha })), quem: perfil.usuarioId });
  atualizarTelas();
  return { ok: true, mensagem: `${linhas.length} ${linhas.length === 1 ? "mês salvo" : "meses salvos"}.` };
}

/**
 * Folha do próprio mês apurado (tela Apuração). A receita do mês é a que já estava guardada (extrato ou digitada) ou,
 * sem ela, a soma das notas: nunca fica zero por falta de digitação, porque o mês entra no RBT12 dos próximos.
 */
export async function salvarFolhaDoMes(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const competencia = competenciaSchema.parse(form.get("competencia"));
  const { perfil, admin } = await exigirDas(empresaId);
  if (competencia >= competenciaAtual()) return { erro: "A folha entra depois que o mês fechar." };
  let folha: string | null;
  try {
    folha = valorOuNulo(form.get("folha"));
  } catch {
    return { erro: "Confira o valor: use um número como 12.345,67." };
  }
  if (folha === null) return { erro: "Informe a folha do mês (0 se não teve)." };
  const { data: empresa } = await admin.from("empresa").select("id, cnpj, conta_id").eq("id", empresaId).single();
  if (!empresa) return { erro: "Empresa não encontrada." };
  const { mesApurado, a, erroHist } = await carregarApuracao(admin, { id: String(empresa.id), cnpj: String(empresa.cnpj), contaId: String(empresa.conta_id) }, competencia);
  if (erroHist) return { erro: "Não consegui ler o histórico agora. Tente de novo." };
  const linha = { empresa_id: empresaId, competencia, ...receitaParaGuardar(mesApurado, a.receitaDoMes), folha, atualizado_em: new Date().toISOString(), atualizado_por: perfil.usuarioId };
  const { error } = await admin.from("das_historico").upsert(linha, { onConflict: "empresa_id,competencia" });
  if (error) return { erro: error.message };
  await auditar(admin, { empresaId, acao: "das_historico", entidade: "empresa", entidadeId: empresaId, depois: [{ c: competencia, receita: linha.receita, folha }], quem: perfil.usuarioId });
  atualizarTelas();
  return { ok: true, mensagem: "Folha do mês salva." };
}

/** Meses do histórico ainda vazios recebem a soma das notas autorizadas de cada mês. */
export async function preencherComNotas(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const competencia = competenciaSchema.parse(form.get("competencia"));
  const { perfil, admin } = await exigirDas(empresaId);
  const meses = janelaDoRbt12(competencia);
  const [{ data: ja }, { data: notas }] = await Promise.all([
    admin.from("das_historico").select("competencia").eq("empresa_id", empresaId).in("competencia", meses),
    admin.from("nota").select("competencia, valor_servico").eq("empresa_id", empresaId).eq("situacao", "autorizada").in("competencia", meses).limit(20000),
  ]);
  const ocupados = new Set((ja ?? []).map((x) => String(x.competencia)));
  const somas = new Map<string, ReturnType<typeof lerValor>>();
  for (const n of notas ?? []) somas.set(String(n.competencia), (somas.get(String(n.competencia)) ?? lerValor("0")).plus(lerValor(String(n.valor_servico))));
  const linhas = meses.filter((c) => !ocupados.has(c) && somas.has(c))
    .map((c) => ({ empresa_id: empresaId, competencia: c, receita: somas.get(c)!.toFixed(2), folha: null, origem: "notas", atualizado_em: new Date().toISOString(), atualizado_por: perfil.usuarioId }));
  if (linhas.length === 0) return { ok: true, mensagem: "Nenhum mês vazio com notas emitidas no sistema." };
  const { error } = await admin.from("das_historico").upsert(linhas, { onConflict: "empresa_id,competencia" });
  if (error) return { erro: error.message };
  atualizarTelas();
  return { ok: true, mensagem: `${linhas.length} ${linhas.length === 1 ? "mês preenchido" : "meses preenchidos"} com as notas emitidas. Confira com o PGDAS-D.` };
}

/** Início de atividade (RBT12 proporcional nos primeiros 12 meses). Em branco = empresa com mais de 12 meses. */
export async function salvarInicioAtividade(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const { perfil, admin } = await exigirDas(empresaId);
  const v = String(form.get("inicio") ?? "").trim();
  if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { erro: "Data inválida." };
  const { error } = await admin.from("empresa").update({ das_inicio_atividade: v || null }).eq("id", empresaId);
  if (error) return { erro: error.message };
  await auditar(admin, { empresaId, acao: "das_inicio_atividade", entidade: "empresa", entidadeId: empresaId, depois: { das_inicio_atividade: v || null }, quem: perfil.usuarioId });
  atualizarTelas();
  return { ok: true, mensagem: "Início de atividade salvo." };
}

const TAMANHO_MAX_EXTRATO = 900_000;

async function textoDoPdf(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);
  return (await extractText(pdf, { mergePages: true })).text;
}

const nomeMes = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;

/**
 * Importa um ou mais extratos do PGDAS-D (PDF): receitas dos meses anteriores + receita do PA e a folha,
 * quando o extrato traz. O extrato manda sobre o que foi digitado ou veio das notas. CNPJ tem de ser o da empresa.
 */
export async function importarExtratos(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const { perfil, admin } = await exigirDas(empresaId);
  const arquivos = form.getAll("extratos").filter((f): f is File => f instanceof File && f.size > 0);
  if (arquivos.length === 0) return { erro: "Escolha o PDF do extrato do PGDAS-D." };
  const { data: emp } = await admin.from("empresa").select("cnpj").eq("id", empresaId).maybeSingle();
  const basico = String(emp?.cnpj ?? "").slice(0, 8);
  const lidos: ExtratoPgdas[] = [];
  for (const f of arquivos) {
    if (f.size > TAMANHO_MAX_EXTRATO) return { erro: `${f.name}: arquivo grande demais para um extrato do PGDAS-D.` };
    try {
      const e = lerExtratoPgdas(await textoDoPdf(new Uint8Array(await f.arrayBuffer())));
      if (e.cnpjBasico !== basico) return { erro: `${f.name}: o extrato é do CNPJ ${e.cnpjBasico}, não desta empresa.` };
      lidos.push(e);
    } catch (err) {
      return { erro: `${f.name}: ${err instanceof ExtratoInvalido ? err.message : "não consegui ler o PDF."}` };
    }
  }
  // extrato mais novo por último: em mês repetido, vale o dado do extrato mais recente
  lidos.sort((a, b) => a.periodo.localeCompare(b.periodo));
  const receitas = new Map<string, string>();
  const folhas = new Map<string, string>();
  for (const e of lidos) {
    for (const r of e.receitas) receitas.set(r.competencia, r.receita);
    for (const x of e.folhas) folhas.set(x.competencia, x.folha);
  }
  const agora = new Date().toISOString();
  const base = (c: string) => ({ empresa_id: empresaId, competencia: c, receita: receitas.get(c) ?? "0.00", origem: "pgdas", atualizado_em: agora, atualizado_por: perfil.usuarioId });
  const comFolha = [...receitas.keys()].filter((c) => folhas.has(c)).map((c) => ({ ...base(c), folha: folhas.get(c)! }));
  const semFolha = [...receitas.keys()].filter((c) => !folhas.has(c)).map(base);
  for (const lote of [comFolha, semFolha]) {
    if (lote.length === 0) continue;
    const { error } = await admin.from("das_historico").upsert(lote, { onConflict: "empresa_id,competencia" });
    if (error) return { erro: /das_historico/.test(error.message) ? "Rode antes o SQL 0031_das_historico.sql no banco." : error.message };
  }
  await auditar(admin, { empresaId, acao: "das_importar_pgdas", entidade: "empresa", entidadeId: empresaId, depois: lidos.map((e) => ({ periodo: e.periodo, rbt12: e.rbt12, total_das: e.totalDas })), quem: perfil.usuarioId });
  atualizarTelas();
  const meses = [...receitas.keys()].sort();
  return { ok: true, mensagem: `${lidos.length === 1 ? "Extrato importado" : `${lidos.length} extratos importados`}: ${meses.length} meses, de ${nomeMes(meses[0]!)} a ${nomeMes(meses.at(-1)!)}${folhas.size ? `, com folha em ${folhas.size}` : ""}.` };
}

/**
 * Guarda a alíquota calculada na apuração de M para as notas de M + 2, em todos os estabelecimentos do CNPJ básico.
 * Recalcula aqui no servidor (não confia no formulário).
 */
export async function usarAliquota(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const competencia = competenciaSchema.parse(form.get("competencia"));
  const { perfil, admin } = await exigirDas(empresaId);
  const { data: empresa } = await admin.from("empresa").select("id, cnpj, conta_id").eq("id", empresaId).single();
  if (!empresa) return { erro: "Empresa não encontrada." };
  const { proxima, estabs } = await carregarApuracao(admin, { id: String(empresa.id), cnpj: String(empresa.cnpj), contaId: String(empresa.conta_id) }, competencia);
  if (proxima.incompleto) return { erro: "O histórico dos 12 meses está incompleto: complete antes de usar a alíquota." };
  if (proxima.aliquotas.length === 0) return { erro: "Nenhuma atividade para calcular." };
  const ids = estabs.map((e) => String(e.id));
  const agora = new Date().toISOString();
  const linhas = ids.flatMap((id) => proxima.aliquotas.map((x) => ({
    empresa_id: id, competencia: proxima.competenciaNotas, anexo: x.anexoInformado, aliquota: x.efetiva, anexo_aplicado: x.anexo,
    rbt12: proxima.rbt12, competencia_base: competencia, origem: "calculo", atualizado_em: agora, atualizado_por: perfil.usuarioId,
  })));
  const { error } = await admin.from("das_aliquota").upsert(linhas, { onConflict: "empresa_id,competencia,anexo" });
  if (error) return { erro: /das_aliquota/.test(error.message) ? "Rode antes o SQL 0032_das_aliquota.sql no banco." : error.message };
  await auditar(admin, { empresaId, acao: "das_aliquota", entidade: "empresa", entidadeId: empresaId, depois: { competencia: proxima.competenciaNotas, rbt12: proxima.rbt12, aliquotas: proxima.aliquotas.map((x) => ({ anexo: x.anexoInformado, aliquota: x.efetiva })), estabelecimentos: ids.length }, quem: perfil.usuarioId });
  atualizarTelas();
  const mes = `${proxima.competenciaNotas.slice(5, 7)}/${proxima.competenciaNotas.slice(0, 4)}`;
  return { ok: true, mensagem: `Alíquota guardada: as notas de ${mes} vão sair com ${proxima.aliquotas.map((x) => `${x.naNota.replace(".", ",")}%`).join(" / ")}${ids.length > 1 ? ` (${ids.length} estabelecimentos)` : ""}.` };
}
