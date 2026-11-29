"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditar } from "@/lib/auditoria/audit";
import { eDono, exigir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Estado } from "../notas/actions";

/** Endereço do próprio sistema, para montar o link do convite (funciona no teste e na produção). */
async function origem(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Link para a pessoa criar a senha. Usuário novo: convite. Usuário que já existe: link de redefinição.
 * O token sai do Supabase Auth (uso único, validade do "Email OTP expiration" do projeto).
 */
async function linkDeAcesso(email: string, nome: string, novo: boolean): Promise<{ link: string; usuarioId: string } | { erro: string }> {
  const admin = supabaseAdmin();
  const tipo = novo ? "invite" : "recovery";
  const { data, error } = novo
    ? await admin.auth.admin.generateLink({ type: "invite", email, options: { data: { nome } } })
    : await admin.auth.admin.generateLink({ type: "recovery", email });
  if (error || !data.user || !data.properties?.hashed_token) {
    const msg = error?.message ?? "não gerou o link";
    return { erro: /already|registered|exists/i.test(msg) ? "Este e-mail já tem acesso ao emissor (em outra conta)." : msg };
  }
  return { link: `${await origem()}/convite?token=${encodeURIComponent(data.properties.hashed_token)}&tipo=${tipo}`, usuarioId: data.user.id };
}

const DIAS_CORTESIA = 60;

const contaSchema = z.object({
  nome: z.string().trim().min(2, "informe o nome da conta").max(200),
  tipo: z.enum(["escritorio", "empresario"]),
  documento: z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v === "" || v.length === 11 || v.length === 14, "CPF ou CNPJ incompleto")
    .transform((v) => v || null),
  responsavel: z.string().trim().min(2, "informe o nome de quem vai entrar").max(200),
  email: z.email("e-mail inválido").transform((v) => v.trim().toLowerCase()),
  telefone: z.string().trim().max(30).optional().transform((v) => v || null),
  dias: z.coerce.number().int().min(0).max(365).default(DIAS_CORTESIA),
});

type DadosConta = { nome: string; tipo: "escritorio" | "empresario"; documento: string | null; responsavel: string; email: string; telefone: string | null; dias: number };

/** Cria a conta em cortesia, o 1º usuário como administrador e o link para criar a senha. Desfaz tudo se falhar. */
async function abrirConta(d: DadosConta, quem: string): Promise<{ contaId: string; link: string } | { erro: string }> {
  const admin = supabaseAdmin();
  const cortesia = d.dias > 0 ? new Date(Date.now() + d.dias * 86_400_000).toISOString().slice(0, 10) : null;
  const { data: conta, error } = await admin.from("conta")
    .insert({ nome: d.nome, tipo: d.tipo, documento: d.documento, email: d.email, telefone: d.telefone, situacao: "teste", cortesia_ate: cortesia })
    .select("id").single();
  if (error || !conta) return { erro: error?.message ?? "não criou a conta" };
  const l = await linkDeAcesso(d.email, d.responsavel, true);
  if ("erro" in l) {
    await admin.from("conta").delete().eq("id", conta.id);
    return { erro: l.erro };
  }
  // empresário também administra a própria conta: cadastra a empresa dele e os usuários
  const p = await admin.from("perfil_usuario").insert({ usuario_id: l.usuarioId, conta_id: conta.id, empresa_id: null, papel: "escritorio_admin", nome: d.responsavel, email: d.email, criado_por: quem });
  if (p.error) {
    await admin.auth.admin.deleteUser(l.usuarioId);
    await admin.from("conta").delete().eq("id", conta.id);
    return { erro: p.error.message };
  }
  await auditar(admin, { empresaId: null, acao: "criar_conta", entidade: "conta", entidadeId: conta.id, depois: { nome: d.nome, tipo: d.tipo, email: d.email, cortesia_ate: cortesia }, quem });
  return { contaId: conta.id, link: l.link };
}

/** Conta nova criada direto pelo dono do produto. */
export async function criarConta(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(eDono(perfil), "Só o dono do produto cria contas.");
  const r = contaSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const c = await abrirConta(r.data, perfil.usuarioId);
  if ("erro" in c) return c;
  revalidatePath("/contas");
  return { ok: true, mensagem: `Conta criada. Envie este link para ${r.data.responsavel} criar a senha: ${c.link}` };
}

/** Pedido de acesso feito na página pública: aprovar abre a conta e gera o link; recusar só marca. */
export async function decidirPedido(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(eDono(perfil), "Só o dono do produto libera acessos.");
  const id = z.uuid().parse(form.get("pedido_id"));
  const aprovar = form.get("decisao") === "aprovar";
  const dias = z.coerce.number().int().min(0).max(365).catch(DIAS_CORTESIA).parse(form.get("dias") ?? DIAS_CORTESIA);
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("pedido_acesso").select("*").eq("id", id).eq("situacao", "pendente").maybeSingle();
  if (!p) return { erro: "Pedido não encontrado ou já decidido." };
  let contaId: string | null = null;
  let link = "";
  if (aprovar) {
    const c = await abrirConta({ nome: p.nome_conta, tipo: p.tipo, documento: p.documento, responsavel: p.responsavel, email: p.email, telefone: p.telefone, dias }, perfil.usuarioId);
    if ("erro" in c) return c;
    contaId = c.contaId;
    link = c.link;
  }
  await admin.from("pedido_acesso").update({ situacao: aprovar ? "aprovado" : "recusado", conta_id: contaId, decidido_em: new Date().toISOString(), decidido_por: perfil.usuarioId }).eq("id", id);
  await auditar(admin, { empresaId: null, acao: aprovar ? "aprovar_pedido_acesso" : "recusar_pedido_acesso", entidade: "pedido_acesso", entidadeId: id, depois: { email: p.email, conta_id: contaId }, quem: perfil.usuarioId });
  revalidatePath("/contas");
  if (!aprovar) return { ok: true, mensagem: `Pedido de ${p.responsavel} recusado.` };
  const zap = p.telefone ? ` WhatsApp: ${p.telefone}.` : "";
  return { ok: true, mensagem: `Acesso liberado. Envie este link para ${p.responsavel} criar a senha (${p.email}).${zap} ${link}` };
}

/** Novo link para quem ainda não criou a senha ou esqueceu. */
export async function novoLink(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(eDono(perfil), "Só o dono do produto gera links de acesso.");
  const usuarioId = z.uuid().parse(form.get("usuario_id"));
  const admin = supabaseAdmin();
  const { data: u } = await admin.from("perfil_usuario").select("email, nome").eq("usuario_id", usuarioId).maybeSingle();
  if (!u?.email) return { erro: "Usuário não encontrado." };
  const { data: auth } = await admin.auth.admin.getUserById(usuarioId);
  const l = await linkDeAcesso(u.email, u.nome ?? "", false);
  if ("erro" in l) return { erro: l.erro };
  await auditar(admin, { empresaId: null, acao: "novo_link_acesso", entidade: "perfil_usuario", entidadeId: usuarioId, depois: { email: u.email }, quem: perfil.usuarioId });
  const ja = auth.user?.last_sign_in_at ? "" : " (ainda não entrou nenhuma vez)";
  return { ok: true, mensagem: `Link para ${u.email}${ja}: ${l.link}` };
}

const situacaoSchema = z.object({
  conta_id: z.uuid(),
  situacao: z.enum(["teste", "ativa", "suspensa", "encerrada"]),
  cortesia_ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("").transform(() => undefined)),
  motivo: z.string().trim().max(300).optional().transform((v) => v || null),
});

/** Liberar, suspender (vê e baixa, não emite) ou encerrar (não entra). Nada é apagado. */
export async function alterarSituacao(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(eDono(perfil), "Só o dono do produto muda a situação da conta.");
  const r = situacaoSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  if (d.conta_id === perfil.contaId && d.situacao !== "ativa") return { erro: "A sua própria conta fica sempre ativa." };
  const admin = supabaseAdmin();
  const { data: antes } = await admin.from("conta").select("situacao, cortesia_ate").eq("id", d.conta_id).maybeSingle();
  if (!antes) return { erro: "Conta não encontrada." };
  const campos = { situacao: d.situacao, motivo_situacao: d.motivo, ...(d.situacao === "teste" ? { cortesia_ate: d.cortesia_ate ?? null } : {}) };
  const { error } = await admin.from("conta").update(campos).eq("id", d.conta_id);
  if (error) return { erro: error.message };
  await auditar(admin, { empresaId: null, acao: "situacao_conta", entidade: "conta", entidadeId: d.conta_id, antes, depois: campos, quem: perfil.usuarioId });
  revalidatePath("/contas");
  return { ok: true, mensagem: "Situação da conta atualizada." };
}
