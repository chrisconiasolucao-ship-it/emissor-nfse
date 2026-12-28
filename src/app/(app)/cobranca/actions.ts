"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { auditar } from "@/lib/auditoria/audit";
import { eDono, exigir, type Perfil } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { asaas, buscarAssinatura, encerrarAssinatura, garantirAssinatura, garantirCliente, mudarValorAssinatura } from "@/lib/cobranca/asaas";
import { valorNaFaixa, type Faixa, type FaixaContratada } from "@/lib/cobranca/regras";
import { empresasQueContam } from "@/lib/cobranca/contagem";
import { sincronizarCobranca } from "@/lib/cobranca/sincronizar";
import { dinheiro, positivo, reais } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Estado } from "../notas/actions";

const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const dataBR = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");

const valorSchema = z.string().trim().min(1, "informe o valor").transform((v, ctx) => {
  try {
    const d = dinheiro(v);
    if (positivo(d)) return d;
  } catch { /* cai no aviso */ }
  ctx.addIssue({ code: "custom", message: "valor inválido" });
  return z.NEVER;
});
const dataSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data inválida");
const pagadorSchema = z.object({
  nome: z.string().trim().min(2, "informe o nome de quem paga").max(200),
  email: z.email("informe o e-mail de quem paga").transform((v) => v.trim().toLowerCase()),
  telefone: z.string().trim().max(30).optional().transform((v) => v || null),
  vencimento: dataSchema.refine((d) => d >= hoje(), "o 1º vencimento não pode ser no passado"),
});
type Pagador = z.infer<typeof pagadorSchema> & { documento: string };

async function dono(): Promise<Perfil> {
  const perfil = await perfilAtual();
  exigir(eDono(perfil), "Só o dono do produto mexe na cobrança.");
  return perfil;
}
const falha = (e: unknown): Estado => ({ erro: e instanceof Error ? e.message : String(e) });
const erros = (e: z.ZodError): Estado => ({ erro: e.issues.map((i) => i.message).join("; ") });
const semSql = (m: string) => (/cobranca/.test(m) && /schema cache|does not exist/.test(m) ? "Rode antes os SQL 0045_cobranca.sql e 0046_faixas_cobranca.sql no banco." : m);
const atualizar = () => revalidatePath("/", "layout");

type Cobranca = { id: string; conta_id: string; tipo: "empresa" | "escritorio"; situacao: string; pagador_nome: string; pagador_documento: string; pagador_email: string; pagador_telefone: string | null; valor: string | number; limite_empresas: number | null; valor_base: string | number | null; valor_extra: string | number | null; primeiro_vencimento: string; asaas_cliente_id: string | null; asaas_assinatura_id: string | null };

async function ler(db: SupabaseClient, id: unknown, situacoes: string[]): Promise<Cobranca> {
  const { data, error } = await db.from("cobranca").select("*").eq("id", z.uuid().parse(id)).in("situacao", situacoes).maybeSingle();
  if (error) throw new Error(semSql(error.message));
  if (!data) throw new Error("Cobrança não encontrada ou já encerrada.");
  return data as Cobranca;
}

/** Cria (ou termina de criar) cliente e assinatura no Asaas. A referência é o id da cobrança: repetir não duplica. */
async function ligarNoAsaas(db: SupabaseClient, c: Cobranca): Promise<void> {
  const a = asaas();
  const cliente = c.asaas_cliente_id ?? await garantirCliente(a, { nome: c.pagador_nome, documento: c.pagador_documento, email: c.pagador_email, telefone: c.pagador_telefone }, c.id);
  const assinatura = await garantirAssinatura(a, { clienteId: cliente, valor: dinheiro(c.valor), vencimento: c.primeiro_vencimento, descricao: "Mensalidade do Teu Emissor" }, c.id);
  const { error } = await db.from("cobranca").update({ asaas_cliente_id: cliente, asaas_assinatura_id: assinatura, situacao: "ativa" }).eq("id", c.id);
  if (error) throw new Error(error.message);
  // a conta em cortesia trava inteira no fim da data; com cobrança, quem não paga em dia trava sozinho (0045)
  const { error: e2 } = await db.from("conta").update({ situacao: "ativa", motivo_situacao: "cobrança ligada" }).eq("id", c.conta_id).eq("situacao", "teste");
  if (e2) throw new Error(`A cobrança foi criada, mas a conta continua em cortesia: ${e2.message}`);
  // a 1ª fatura pode demorar alguns segundos no Asaas; o aviso e a rotina diária completam
  await sincronizarCobranca(db, { id: c.id, asaas_assinatura_id: assinatura }, a).catch((e) => console.error(JSON.stringify({ acao: "conferir_cobranca", cobranca: c.id, erro: String(e) })));
}

async function abrir(perfil: Perfil, d: { contaId: string; tipo: "empresa" | "escritorio"; empresas: string[]; faixa: FaixaContratada | null; valor: string; trava: boolean; pagador: Pagador }): Promise<Estado> {
  const db = supabaseAdmin();
  asaas(); // sem a chave, para antes de gravar
  const { data: c, error } = await db.from("cobranca").insert({
    conta_id: d.contaId, tipo: d.tipo, pagador_nome: d.pagador.nome, pagador_documento: d.pagador.documento, pagador_email: d.pagador.email, pagador_telefone: d.pagador.telefone,
    valor: d.valor, ...(d.faixa ?? {}), primeiro_vencimento: d.pagador.vencimento, trava_atraso: d.trava, criado_por: perfil.usuarioId,
  }).select("*").single();
  if (error || !c) return { erro: error?.code === "23505" ? "Este escritório já tem uma mensalidade." : semSql(error?.message ?? "não gravou a cobrança") };
  // só a empresa que paga a própria mensalidade fica ligada à cobrança; as do escritório contam sozinhas (0046)
  const l = d.empresas.length === 0 ? { error: null } : await db.from("cobranca_empresa").insert(d.empresas.map((empresa_id) => ({ empresa_id, cobranca_id: c.id })));
  if (l.error) {
    await db.from("cobranca").delete().eq("id", c.id);
    return { erro: l.error.code === "23505" ? "Uma das empresas já tem quem pague. Atualize a página." : l.error.message };
  }
  await auditar(db, { empresaId: null, acao: "abrir_cobranca", entidade: "cobranca", entidadeId: c.id, depois: { tipo: d.tipo, conta_id: d.contaId, empresas: d.empresas, faixa: d.faixa, valor: d.valor, vencimento: d.pagador.vencimento, trava: d.trava }, quem: perfil.usuarioId });
  try {
    await ligarNoAsaas(db, c as Cobranca);
  } catch (e) {
    atualizar();
    return { erro: `${e instanceof Error ? e.message : String(e)} A cobrança ficou como Incompleta: use Tentar de novo ou Parar de cobrar.` };
  }
  atualizar();
  return { ok: true, mensagem: `Cobrança criada: ${reais(d.valor)} por mês, 1º vencimento em ${dataBR(d.pagador.vencimento)}.` };
}

/** A própria empresa paga: dentro de um escritório ou contratando direto. */
export async function cobrarEmpresa(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await dono();
  try {
    const p = pagadorSchema.safeParse(Object.fromEntries(form));
    if (!p.success) return erros(p.error);
    const v = valorSchema.safeParse(form.get("valor") ?? "");
    if (!v.success) return erros(v.error);
    const { data: e } = await supabaseAdmin().from("empresa").select("id, conta_id, cnpj").eq("id", z.uuid().parse(form.get("empresa_id"))).maybeSingle();
    if (!e) return { erro: "Empresa não encontrada." };
    return await abrir(perfil, { contaId: e.conta_id, tipo: "empresa", empresas: [e.id], faixa: null, valor: v.data, trava: form.get("trava") === "on", pagador: { ...p.data, documento: e.cnpj } });
  } catch (e) {
    return falha(e);
  }
}

/** Faixa escolhida na tela. Valor combinado, se digitado, entra no lugar do valor da faixa. */
async function faixaEscolhida(db: SupabaseClient, form: FormData): Promise<FaixaContratada> {
  const ate = z.coerce.number().int().min(1).safeParse(form.get("faixa") || undefined);
  if (!ate.success) throw new Error("Escolha a faixa.");
  const { data, error } = await db.from("cobranca_faixa").select("ate_empresas, valor, valor_extra").eq("ate_empresas", ate.data).maybeSingle();
  if (error) throw new Error(semSql(error.message));
  if (!data) throw new Error("Essa faixa não existe mais. Atualize a página.");
  const f = data as Faixa;
  let base = dinheiro(f.valor);
  if (String(form.get("valor") ?? "").trim()) {
    const v = valorSchema.safeParse(form.get("valor"));
    if (!v.success) throw new Error("Valor combinado inválido.");
    base = v.data;
  }
  return { limite_empresas: f.ate_empresas, valor_base: base, valor_extra: f.valor_extra ? dinheiro(f.valor_extra) : null };
}

/** O escritório paga uma mensalidade só, pela faixa. As empresas dele que emitem contam sozinhas. */
export async function cobrarEscritorio(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await dono();
  try {
    const p = pagadorSchema.safeParse(Object.fromEntries(form));
    if (!p.success) return erros(p.error);
    const documento = String(form.get("documento") ?? "").replace(/\D/g, "");
    if (documento.length !== 11 && documento.length !== 14) return { erro: "Informe o CNPJ ou CPF do escritório." };
    const contaId = z.uuid().parse(form.get("conta_id"));
    const db = supabaseAdmin();
    const faixa = await faixaEscolhida(db, form);
    const contam = await empresasQueContam(db, contaId);
    return await abrir(perfil, { contaId, tipo: "escritorio", empresas: [], faixa, valor: valorNaFaixa(faixa, contam.length), trava: form.get("trava") === "on", pagador: { ...p.data, documento } });
  } catch (e) {
    return falha(e);
  }
}

/** Troca a faixa do escritório ou, com "manter", só acerta o valor pelas empresas extras de hoje. */
export async function mudarFaixa(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await dono();
  try {
    const db = supabaseAdmin();
    const c = await ler(db, form.get("cobranca_id"), ["ativa"]);
    if (c.tipo !== "escritorio") return { erro: "Esta cobrança é de uma empresa só." };
    const manter = form.get("manter") === "on" && c.limite_empresas !== null && c.valor_base !== null;
    const faixa: FaixaContratada = manter ? { limite_empresas: c.limite_empresas!, valor_base: c.valor_base!, valor_extra: c.valor_extra } : await faixaEscolhida(db, form);
    const contam = await empresasQueContam(db, c.conta_id);
    const valor = valorNaFaixa(faixa, contam.length);
    const geradas = form.get("geradas") === "on";
    const mudou = valor !== dinheiro(c.valor);
    // mexer na assinatura cancela o Pix Automático: só quando o valor muda mesmo
    if (mudou) await mudarValorAssinatura(asaas(), c.asaas_assinatura_id!, valor, geradas);
    const { error } = await db.from("cobranca").update({ ...faixa, valor }).eq("id", c.id);
    if (error) return { erro: `${mudou ? "O valor mudou no Asaas, mas não aqui" : "A faixa não foi salva"}: ${error.message}. Salve de novo.` };
    await auditar(db, { empresaId: null, acao: "faixa_cobranca", entidade: "cobranca", entidadeId: c.id, antes: { valor: c.valor, limite_empresas: c.limite_empresas, valor_base: c.valor_base, valor_extra: c.valor_extra }, depois: { ...faixa, valor, empresas: contam.length, geradas }, quem: perfil.usuarioId });
    if (mudou) await sincronizarCobranca(db, { id: c.id, asaas_assinatura_id: c.asaas_assinatura_id! }).catch(() => undefined);
    atualizar();
    if (!mudou) return { ok: true, mensagem: `Faixa salva. O valor continua ${reais(valor)} por mês.` };
    return { ok: true, mensagem: `Agora ${reais(valor)} por mês${geradas ? "" : ", a partir das próximas cobranças; as já geradas ficam no valor antigo"}.` };
  } catch (e) {
    return falha(e);
  }
}

export async function mudarValor(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await dono();
  try {
    const v = valorSchema.safeParse(form.get("valor") ?? "");
    if (!v.success) return erros(v.error);
    const db = supabaseAdmin();
    const c = await ler(db, form.get("cobranca_id"), ["ativa"]);
    if (c.tipo !== "empresa") return { erro: "O valor do escritório muda pela faixa." };
    if (dinheiro(c.valor) === v.data) return { ok: true, mensagem: "O valor já era esse." };
    const geradas = form.get("geradas") === "on";
    await mudarValorAssinatura(asaas(), c.asaas_assinatura_id!, v.data, geradas);
    const { error } = await db.from("cobranca").update({ valor: v.data }).eq("id", c.id);
    if (error) return { erro: `O valor mudou no Asaas, mas não aqui: ${error.message}. Salve de novo.` };
    await auditar(db, { empresaId: null, acao: "valor_cobranca", entidade: "cobranca", entidadeId: c.id, antes: { valor: c.valor }, depois: { valor: v.data, geradas }, quem: perfil.usuarioId });
    await sincronizarCobranca(db, { id: c.id, asaas_assinatura_id: c.asaas_assinatura_id! }).catch(() => undefined);
    atualizar();
    return { ok: true, mensagem: `Valor mudado para ${reais(v.data)}${geradas ? "" : " nas próximas cobranças; as já geradas ficam no valor antigo"}.` };
  } catch (e) {
    return falha(e);
  }
}

/** Travar ou não por atraso, e prazo combinado com o cliente. */
export async function mudarRegras(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await dono();
  try {
    const prazo = dataSchema.or(z.literal("")).safeParse(form.get("prazo_ate") ?? "");
    if (!prazo.success) return { erro: "Data do prazo inválida." };
    const db = supabaseAdmin();
    const c = await ler(db, form.get("cobranca_id"), ["ativa"]);
    const campos = { trava_atraso: form.get("trava") === "on", prazo_ate: prazo.data || null };
    const { error } = await db.from("cobranca").update(campos).eq("id", c.id);
    if (error) return { erro: error.message };
    await auditar(db, { empresaId: null, acao: "regras_cobranca", entidade: "cobranca", entidadeId: c.id, depois: campos, quem: perfil.usuarioId });
    atualizar();
    return { ok: true, mensagem: !campos.trava_atraso ? "Esta cobrança não trava a emissão, mesmo atrasada." : campos.prazo_ate ? `Emite até ${dataBR(campos.prazo_ate)}, mesmo com atraso.` : "Trava depois de 10 dias de atraso." };
  } catch (e) {
    return falha(e);
  }
}

/** Lê de novo no Asaas ou, se ficou incompleta, termina de criar. */
export async function conferirCobranca(_: Estado, form: FormData): Promise<Estado> {
  await dono();
  try {
    const db = supabaseAdmin();
    const c = await ler(db, form.get("cobranca_id"), ["ativa", "criando"]);
    if (c.situacao === "criando") {
      await ligarNoAsaas(db, c);
      atualizar();
      return { ok: true, mensagem: "Cobrança criada no Asaas." };
    }
    const n = await sincronizarCobranca(db, { id: c.id, asaas_assinatura_id: c.asaas_assinatura_id! });
    atualizar();
    return { ok: true, mensagem: `Conferido no Asaas: ${n} ${n === 1 ? "fatura" : "faturas"}.` };
  } catch (e) {
    return falha(e);
  }
}

/** Para de cobrar: encerra a assinatura no Asaas e as empresas voltam a "sem cobrança". O histórico fica. */
export async function pararCobranca(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await dono();
  try {
    if (form.get("confirmo") !== "on") return { erro: "Marque a confirmação para parar de cobrar." };
    const db = supabaseAdmin();
    const c = await ler(db, form.get("cobranca_id"), ["ativa", "criando"]);
    const a = asaas();
    const assinatura = c.asaas_assinatura_id ?? await buscarAssinatura(a, c.id);
    if (assinatura) await encerrarAssinatura(a, assinatura);
    const { error } = await db.from("cobranca").update({ situacao: "cancelada", cancelada_em: new Date().toISOString() }).eq("id", c.id);
    if (error) return { erro: error.message };
    const l = await db.from("cobranca_empresa").delete().eq("cobranca_id", c.id);
    if (l.error) return { erro: l.error.message };
    await auditar(db, { empresaId: null, acao: "parar_cobranca", entidade: "cobranca", entidadeId: c.id, antes: { situacao: c.situacao, valor: c.valor }, quem: perfil.usuarioId });
    atualizar();
    return { ok: true, mensagem: c.tipo === "escritorio" ? "Cobrança encerrada. As empresas do escritório voltaram para sem cobrança." : "Cobrança encerrada. A empresa voltou para sem cobrança." };
  } catch (e) {
    return falha(e);
  }
}

/** Faixas do escritório: até quantas empresas, o valor por mês e, na última, o valor por empresa extra. Não muda quem já paga. */
export async function salvarFaixas(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await dono();
  try {
    const ates = form.getAll("ate").map((x) => String(x).trim());
    const valores = form.getAll("faixa_valor").map((x) => String(x).trim());
    const linhas: { ate_empresas: number; valor: string; valor_extra: string | null }[] = [];
    for (const [i, ate] of ates.entries()) {
      const valor = valores[i] ?? "";
      if (!ate && !valor) continue;
      const n = z.coerce.number().int().min(1).max(100_000).safeParse(ate || undefined);
      const v = valorSchema.safeParse(valor);
      if (!n.success || !v.success) return { erro: `Faixa ${i + 1}: preencha a quantidade de empresas e o valor.` };
      if (linhas.some((l) => l.ate_empresas === n.data)) return { erro: `Há duas faixas para até ${n.data} empresas.` };
      linhas.push({ ate_empresas: n.data, valor: v.data, valor_extra: null });
    }
    linhas.sort((x, y) => x.ate_empresas - y.ate_empresas);
    if (String(form.get("valor_extra") ?? "").trim()) {
      const x = valorSchema.safeParse(form.get("valor_extra"));
      if (!x.success) return { erro: "Valor por empresa extra inválido." };
      const ultima = linhas.at(-1);
      if (!ultima) return { erro: "Cadastre pelo menos uma faixa antes do valor por empresa extra." };
      ultima.valor_extra = x.data;
    }
    const db = supabaseAdmin();
    const { data: antes, error: e0 } = await db.from("cobranca_faixa").select("ate_empresas, valor, valor_extra");
    if (e0) return { erro: semSql(e0.message) };
    if (linhas.length) {
      const { error } = await db.from("cobranca_faixa").upsert(linhas, { onConflict: "ate_empresas" });
      if (error) return { erro: error.message };
    }
    const tirar = (antes ?? []).map((x) => Number(x.ate_empresas)).filter((n) => !linhas.some((l) => l.ate_empresas === n));
    if (tirar.length) {
      const { error } = await db.from("cobranca_faixa").delete().in("ate_empresas", tirar);
      if (error) return { erro: error.message };
    }
    await auditar(db, { empresaId: null, acao: "faixas_cobranca", entidade: "cobranca_faixa", entidadeId: null, antes, depois: linhas, quem: perfil.usuarioId });
    revalidatePath("/cobranca");
    return { ok: true, mensagem: "Faixas salvas. Quem já paga continua no valor atual." };
  } catch (e) {
    return falha(e);
  }
}
