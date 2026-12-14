"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditar } from "@/lib/auditoria/audit";
import { eDono, exigir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { conferirMudanca, podeGerirUsuariosDaConta, type Mudanca } from "@/lib/auth/usuarios-conta";
import { enviarEmailDoSistema, FalhaNoEnvio, montarEmailAcesso } from "@/lib/envio/acesso";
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
    if (novo && /already|registered|exists/i.test(msg)) {
      // Login que ficou sem conta (convite antigo, pedido apagado): reaproveita com link de senha nova.
      const r = await admin.auth.admin.generateLink({ type: "recovery", email });
      if (r.error || !r.data.user || !r.data.properties?.hashed_token) return { erro: r.error?.message ?? "não gerou o link" };
      const { count } = await admin.from("perfil_usuario").select("usuario_id", { count: "exact", head: true }).eq("usuario_id", r.data.user.id);
      if ((count ?? 0) > 0) return { erro: "Este e-mail já tem acesso ao emissor (em outra conta)." };
      return { link: `${await origem()}/convite?token=${encodeURIComponent(r.data.properties.hashed_token)}&tipo=recovery`, usuarioId: r.data.user.id };
    }
    return { erro: msg };
  }
  return { link: `${await origem()}/convite?token=${encodeURIComponent(data.properties.hashed_token)}&tipo=${tipo}`, usuarioId: data.user.id };
}

const DIAS_CORTESIA = 60;

/**
 * Manda o link por e-mail para a pessoa. Se o e-mail não estiver configurado ou falhar, devolve o link
 * na mensagem para o dono mandar por WhatsApp. Respostas ao e-mail vão para o dono do produto.
 */
async function entregarLink(p: { email: string; nome: string; link: string; tipo: "convite" | "nova_senha" | "liberado"; respostaPara: string | null }): Promise<string> {
  const quem = `${p.nome || p.email} (${p.email})`;
  try {
    const id = await enviarEmailDoSistema(p.email, montarEmailAcesso({ nome: p.nome, link: p.link, tipo: p.tipo, validade: "24 horas" }), p.respostaPara);
    if (id !== null && p.tipo === "liberado") return `${quem} recebeu um e-mail avisando que já pode entrar com a senha criada no pedido.`;
    if (id !== null) return `O link para criar a senha foi enviado por e-mail para ${quem}. Se a pessoa não achar, peça para olhar no spam ou mande este link pelo WhatsApp: ${p.link}`;
    if (p.tipo === "liberado") return `O envio de e-mail ainda não está configurado. Avise ${quem} que já pode entrar em ${p.link} com a senha criada no pedido.`;
    return `O envio de e-mail ainda não está configurado. Mande este link para ${quem} pelo WhatsApp: ${p.link}`;
  } catch (e) {
    const motivo = e instanceof FalhaNoEnvio ? e.message : (e as Error).message;
    if (p.tipo === "liberado") return `Não consegui enviar o e-mail (${motivo}). Avise ${quem} que já pode entrar em ${p.link} com a senha criada no pedido.`;
    return `Não consegui enviar o e-mail (${motivo}). Mande este link para ${quem} pelo WhatsApp: ${p.link}`;
  }
}

const contaSchema = z.object({
  nome: z.string().trim().min(2, "informe o nome da conta").max(200),
  tipo: z.enum(["escritorio", "empresario"]),
  documento: z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v === "" || v.length === 11 || v.length === 14, "CPF ou CNPJ incompleto")
    .transform((v) => v || null),
  responsavel: z.string().trim().min(2, "informe o nome de quem vai entrar").max(200),
  email: z.email("e-mail inválido").transform((v) => v.trim().toLowerCase()),
  telefone: z.string().trim().max(30).optional().transform((v) => v || null),
  dias: z.coerce.number().int().min(0).max(365).default(DIAS_CORTESIA),
  acesso: z.enum(["completo", "busca"]).catch("completo"),
});

/** completo = TEU EMISSOR NFSE; busca = só buscar no ADN e baixar em lote (TEU BUSCA ADN, 0034). */
type Acesso = "completo" | "busca";
type DadosConta = { nome: string; tipo: "escritorio" | "empresario"; documento: string | null; responsavel: string; email: string; telefone: string | null; dias: number; acesso: Acesso };

/** Cria a conta em cortesia, o 1º usuário como administrador e o link para criar a senha. Desfaz tudo se falhar. */
async function abrirConta(d: DadosConta, quem: string, usuarioExistente?: string): Promise<{ contaId: string; link: string } | { erro: string }> {
  const admin = supabaseAdmin();
  const cortesia = d.dias > 0 ? new Date(Date.now() + d.dias * 86_400_000).toISOString().slice(0, 10) : null;
  const { data: conta, error } = await admin.from("conta")
    .insert({ nome: d.nome, tipo: d.tipo, documento: d.documento, email: d.email, telefone: d.telefone, situacao: "teste", cortesia_ate: cortesia })
    .select("id").single();
  if (error || !conta) return { erro: error?.message ?? "não criou a conta" };
  // só buscar e baixar: tira o emissor que a conta ganha ao nascer (0029) e liga a busca
  if (d.acesso === "busca") {
    const agora = new Date().toISOString();
    const m = await admin.from("conta_modulo").upsert([
      { conta_id: conta.id, modulo: "emissor", liberado: false, ate: null, atualizado_em: agora },
      { conta_id: conta.id, modulo: "busca", liberado: true, ate: null, atualizado_em: agora },
    ], { onConflict: "conta_id,modulo" });
    if (m.error) {
      await admin.from("conta").delete().eq("id", conta.id);
      return { erro: /busca|enum/.test(m.error.message) ? "Rode antes o SQL 0034_acesso_busca.sql no banco." : m.error.message };
    }
  }
  // pedido com senha já criada: o login já existe, só liga à conta; senão, convite com link para criar a senha
  const l = usuarioExistente ? { usuarioId: usuarioExistente, link: `${await origem()}/login` } : await linkDeAcesso(d.email, d.responsavel, true);
  if ("erro" in l) {
    await admin.from("conta").delete().eq("id", conta.id);
    return { erro: l.erro };
  }
  // empresário também administra a própria conta: cadastra a empresa dele e os usuários
  const p = await admin.from("perfil_usuario").insert({ usuario_id: l.usuarioId, conta_id: conta.id, empresa_id: null, papel: "escritorio_admin", nome: d.responsavel, email: d.email, criado_por: quem });
  if (p.error) {
    if (!usuarioExistente && l.link.includes("tipo=invite")) await admin.auth.admin.deleteUser(l.usuarioId);
    await admin.from("conta").delete().eq("id", conta.id);
    return { erro: p.error.message };
  }
  await auditar(admin, { empresaId: null, acao: "criar_conta", entidade: "conta", entidadeId: conta.id, depois: { nome: d.nome, tipo: d.tipo, email: d.email, cortesia_ate: cortesia, acesso: d.acesso }, quem });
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
  const aviso = await entregarLink({ email: r.data.email, nome: r.data.responsavel, link: c.link, tipo: "convite", respostaPara: perfil.email });
  return { ok: true, mensagem: `Conta criada. ${aviso}` };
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
    const tipo = form.get("tipo") === "empresario" ? "empresario" : "escritorio";
    const acesso: Acesso = form.get("acesso") === "busca" ? "busca" : "completo";
    const c = await abrirConta({ nome: p.nome_conta, tipo, documento: p.documento, responsavel: p.responsavel, email: p.email, telefone: p.telefone, dias, acesso }, perfil.usuarioId, p.usuario_id ?? undefined);
    if ("erro" in c) return c;
    contaId = c.contaId;
    link = c.link;
  }
  // recusado: o login criado no pedido é apagado (não tem conta nem perfil)
  if (!aprovar && p.usuario_id) {
    const { count } = await admin.from("perfil_usuario").select("usuario_id", { count: "exact", head: true }).eq("usuario_id", p.usuario_id);
    if (!count) await admin.auth.admin.deleteUser(p.usuario_id);
  }
  await admin.from("pedido_acesso").update({ situacao: aprovar ? "aprovado" : "recusado", conta_id: contaId, decidido_em: new Date().toISOString(), decidido_por: perfil.usuarioId }).eq("id", id);
  await auditar(admin, { empresaId: null, acao: aprovar ? "aprovar_pedido_acesso" : "recusar_pedido_acesso", entidade: "pedido_acesso", entidadeId: id, depois: { email: p.email, conta_id: contaId }, quem: perfil.usuarioId });
  revalidatePath("/contas");
  if (!aprovar) return { ok: true, mensagem: `Pedido de ${p.responsavel} recusado.` };
  const aviso = await entregarLink({ email: p.email, nome: p.responsavel, link, tipo: p.usuario_id ? "liberado" : "convite", respostaPara: perfil.email });
  return { ok: true, mensagem: `Acesso liberado. ${aviso}${p.telefone ? ` (WhatsApp: ${p.telefone})` : ""}` };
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
  const aviso = await entregarLink({ email: u.email, nome: u.nome ?? "", link: l.link, tipo: ja ? "convite" : "nova_senha", respostaPara: perfil.email });
  return { ok: true, mensagem: `${aviso}${ja}` };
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

const MODULOS_IDS = ["emissor", "busca", "rad", "das"] as const;
const dataOpcional = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("").transform(() => undefined));

/** Módulos da conta (0029): marcar libera, desmarcar tira (nada é apagado); data de fim opcional por módulo. */
export async function alterarModulos(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(eDono(perfil), "Só o dono do produto libera módulos.");
  const contaId = z.uuid().parse(form.get("conta_id"));
  const linhas = [];
  for (const m of MODULOS_IDS) {
    const ate = dataOpcional.safeParse(form.get(`ate_${m}`) ?? "");
    if (!ate.success) return { erro: "Data de fim inválida." };
    linhas.push({ conta_id: contaId, modulo: m, liberado: form.get(`m_${m}`) === "on", ate: ate.data ?? null, atualizado_em: new Date().toISOString() });
  }
  if (contaId === perfil.contaId && !linhas.find((l) => l.modulo === "emissor")!.liberado) return { erro: "A sua própria conta fica sempre com o Emissor." };
  const admin = supabaseAdmin();
  const { data: antes } = await admin.from("conta_modulo").select("modulo, liberado, ate").eq("conta_id", contaId);
  const { error } = await admin.from("conta_modulo").upsert(linhas, { onConflict: "conta_id,modulo" });
  if (error) return { erro: /conta_modulo/.test(error.message) ? "Rode antes o SQL 0029_modulos.sql no banco." : /busca/.test(error.message) ? "Rode antes o SQL 0034_acesso_busca.sql no banco." : error.message };
  await auditar(admin, { empresaId: null, acao: "modulos_conta", entidade: "conta", entidadeId: contaId, antes, depois: linhas.map(({ modulo, liberado, ate }) => ({ modulo, liberado, ate })), quem: perfil.usuarioId });
  revalidatePath("/contas");
  return { ok: true, mensagem: "Módulos da conta atualizados." };
}

/** Troca de escritório (0037) contestada ou com certificado de procurador: o dono decide com quem a emissão fica. */
export async function decidirTroca(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(eDono(perfil), "Só o dono do produto decide troca de escritório.");
  const id = z.uuid().parse(form.get("troca_id"));
  const passar = form.get("decisao") === "passar";
  const admin = supabaseAdmin();
  const { error } = passar
    ? await admin.rpc("fn_concluir_troca_escritorio", { p_troca_id: id, p_como: "dono", p_quem: perfil.usuarioId })
    : await admin.rpc("fn_recusar_troca_escritorio", { p_troca_id: id, p_quem: perfil.usuarioId });
  if (error) return { erro: error.message };
  await auditar(admin, { empresaId: null, acao: passar ? "troca_escritorio_passar" : "troca_escritorio_manter", entidade: "troca_escritorio", entidadeId: id, quem: perfil.usuarioId });
  revalidatePath("/contas");
  return { ok: true, mensagem: passar ? "A emissão passou para o escritório novo." : "A emissão continua no escritório antigo; o novo só consulta." };
}

const pessoaSchema = z.object({
  conta_id: z.uuid(),
  nome: z.string().trim().min(2, "informe o nome da pessoa").max(200),
  email: z.email("e-mail inválido").transform((v) => v.trim().toLowerCase()),
  papel: z.enum(["escritorio_admin", "escritorio_operador"]),
});

/**
 * Mais uma pessoa no escritório (11/12/2026): entra na mesma conta, vê todas as empresas dela e recebe
 * por e-mail o link para criar a senha (o mesmo convite da conta nova).
 */
export async function adicionarUsuarioConta(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = pessoaSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  exigir(podeGerirUsuariosDaConta(perfil, d.conta_id), "Só o dono do produto adiciona usuários ao escritório.");
  const admin = supabaseAdmin();
  const { data: conta } = await admin.from("conta").select("id, nome").eq("id", d.conta_id).maybeSingle();
  if (!conta) return { erro: "Conta não encontrada." };
  const { count } = await admin.from("perfil_usuario").select("usuario_id", { count: "exact", head: true }).ilike("email", d.email.replace(/[\\%_]/g, (c) => `\\${c}`));
  if ((count ?? 0) > 0) return { erro: "Este e-mail já tem acesso ao emissor. Cada pessoa entra com um e-mail próprio." };
  const l = await linkDeAcesso(d.email, d.nome, true);
  if ("erro" in l) return l;
  const p = await admin.from("perfil_usuario").insert({ usuario_id: l.usuarioId, conta_id: d.conta_id, empresa_id: null, papel: d.papel, nome: d.nome, email: d.email, criado_por: perfil.usuarioId });
  if (p.error) {
    if (l.link.includes("tipo=invite")) await admin.auth.admin.deleteUser(l.usuarioId);
    return { erro: p.error.message };
  }
  await auditar(admin, { empresaId: null, acao: "criar_usuario_escritorio", entidade: "perfil_usuario", entidadeId: l.usuarioId, depois: { conta_id: d.conta_id, email: d.email, papel: d.papel }, quem: perfil.usuarioId });
  revalidatePath("/contas");
  const aviso = await entregarLink({ email: d.email, nome: d.nome, link: l.link, tipo: "convite", respostaPara: perfil.email });
  return { ok: true, mensagem: `${d.nome} agora faz parte de ${conta.nome}. ${aviso}` };
}

/** Trocar o papel (administrador ou operador), desativar ou reativar uma pessoa da conta. Nada é apagado. */
export async function alterarUsuarioConta(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const usuarioId = z.uuid().parse(form.get("usuario_id"));
  const admin = supabaseAdmin();
  const { data: alvo } = await admin.from("perfil_usuario").select("usuario_id, conta_id, papel, ativo, nome, email").eq("usuario_id", usuarioId).maybeSingle();
  if (!alvo) return { erro: "Usuário não encontrado." };
  exigir(podeGerirUsuariosDaConta(perfil, alvo.conta_id), "Só o dono do produto muda os usuários do escritório.");
  const acao = form.get("acao");
  const m: Mudanca | null = acao === "papel"
    ? { tipo: "papel", papel: z.enum(["escritorio_admin", "escritorio_operador"]).parse(form.get("papel")) }
    : acao === "desativar" ? { tipo: "ativo", ativo: false } : acao === "reativar" ? { tipo: "ativo", ativo: true } : null;
  if (!m) return { erro: "Ação inválida." };
  if (m.tipo === "papel" && m.papel === alvo.papel) return { ok: true, mensagem: "O papel já era esse." };
  const { data: daConta } = await admin.from("perfil_usuario").select("usuario_id, papel, ativo").eq("conta_id", alvo.conta_id);
  const erro = conferirMudanca(perfil.usuarioId, alvo, daConta ?? [], m);
  if (erro) return { erro };
  const campos = m.tipo === "papel" ? { papel: m.papel } : { ativo: m.ativo };
  const { error } = await admin.from("perfil_usuario").update(campos).eq("usuario_id", usuarioId);
  if (error) return { erro: error.message };
  await auditar(admin, { empresaId: null, acao: m.tipo === "papel" ? "papel_usuario" : m.ativo ? "reativar_usuario" : "desativar_usuario", entidade: "perfil_usuario", entidadeId: usuarioId, antes: { papel: alvo.papel, ativo: alvo.ativo }, depois: campos, quem: perfil.usuarioId });
  revalidatePath("/contas");
  const quem = alvo.nome || alvo.email || "A pessoa";
  if (m.tipo === "papel") return { ok: true, mensagem: `${quem} agora é ${m.papel === "escritorio_admin" ? "administrador" : "operador"} do escritório.` };
  return { ok: true, mensagem: m.ativo ? `${quem} voltou a ter acesso.` : `${quem} não entra mais no emissor. O que essa pessoa fez continua guardado.` };
}
