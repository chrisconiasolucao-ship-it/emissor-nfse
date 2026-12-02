"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { auditar, ipDe, logSeguranca } from "@/lib/auditoria/audit";
import { AssinaturaIndisponivel, gerarFaturamentoAssinado, podeAssinarPelaConta, type Pedido } from "@/lib/assinatura/faturamento";
import { avisarPedidoAssinado } from "@/lib/assinatura/aviso";
import { eEscritorio, exigir, podeGerirEmpresa, podeVer } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import type { Estado } from "../../notas/actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAMINHO = "/relatorios/assinados";

function textoErro(e: unknown): string {
  if (e instanceof AssinaturaIndisponivel) return e.message;
  return `Não foi possível assinar: ${e instanceof Error ? e.message : String(e)}`;
}

/** Assina o pedido agora (aprovação do escritório ou empresa liberada) e grava o resultado. */
async function assinarAgora(pedido: Pedido, automatico: boolean): Promise<Estado> {
  const perfil = await perfilAtual();
  const db = await supabaseServidor();
  const admin = supabaseAdmin();
  const ip = ipDe(await headers());
  const decidido = { decidido_por: perfil.usuarioId, decidido_por_nome: perfil.nome ?? perfil.email, decidido_em: new Date().toISOString(), automatico };
  try {
    const r = await gerarFaturamentoAssinado(db, admin, perfil, pedido);
    const { error } = await admin.from("pedido_assinatura").update({
      ...decidido, situacao: "assinado", storage_path: r.storagePath, sha256: r.sha256, total: r.total, assinaturas: r.assinaturas, erro: null,
    }).eq("id", pedido.id);
    if (error) return { erro: `Assinou, mas não gravou o pedido: ${error.message}` };
    await auditar(admin, { empresaId: pedido.empresa_id, acao: "assinar_relatorio", entidade: "pedido_assinatura", entidadeId: pedido.id, depois: { ano: pedido.ano, sha256: r.sha256, assinaturas: r.assinaturas, automatico }, quem: perfil.usuarioId, ip });
    await logSeguranca(admin, { evento: "uso_certificado", usuarioId: perfil.usuarioId, email: perfil.email, ip, empresaId: pedido.empresa_id, alvo: `pedido_assinatura:${pedido.id}`, detalhe: { relatorio: "faturamento", ano: pedido.ano, automatico } }).catch(() => null);
    await avisarPedidoAssinado(admin, pedido.id).catch(() => null);
    revalidatePath(CAMINHO);
    return { ok: true, mensagem: `Faturamento de ${pedido.ano} assinado (${r.assinaturas.length === 2 ? "empresa e contador" : "contador"}). Já pode baixar.` };
  } catch (e) {
    const erro = textoErro(e);
    // pedido automático que falhou volta para a fila do contador, com o motivo
    await admin.from("pedido_assinatura").update(automatico ? { erro, automatico: false } : { erro }).eq("id", pedido.id);
    revalidatePath(CAMINHO);
    return { erro: automatico ? `${erro} O pedido ficou na fila do escritório.` : erro };
  }
}

/** Cliente (ou escritório) pede o faturamento do ano assinado. */
export async function pedirFaturamentoAssinado(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  if (eEscritorio(perfil)) return { erro: "O escritório não precisa pedir: use Baixar PDF assinado no relatório Faturamento mensal." };
  const empresaId = String(form.get("empresa") ?? "");
  const ano = Number(form.get("ano"));
  if (!UUID.test(empresaId)) return { erro: "Escolha uma empresa no filtro antes de pedir o faturamento assinado." };
  if (!Number.isInteger(ano) || ano < 2020 || ano > 2100) return { erro: "Ano inválido." };
  exigir(podeVer(perfil, empresaId), "Você não tem acesso a esta empresa.");
  const admin = supabaseAdmin();
  const { data: emp } = await admin.from("empresa").select("conta_id, faturamento_assinado_auto").eq("id", empresaId).maybeSingle();
  if (!emp) return { erro: "Empresa não encontrada." };

  const { data: aberto } = await admin.from("pedido_assinatura").select("id").eq("empresa_id", empresaId).eq("ano", ano).eq("situacao", "pendente").maybeSingle();
  let id = aberto?.id as string | undefined;
  if (!id) {
    const { data: novo, error } = await admin.from("pedido_assinatura").insert({
      conta_id: emp.conta_id, empresa_id: empresaId, ano, pedido_por: perfil.usuarioId, pedido_por_nome: perfil.nome ?? perfil.email,
    }).select("id").single();
    if (error || !novo) return { erro: `Não registrou o pedido: ${error?.message ?? "sem retorno"}` };
    id = String(novo.id);
  }
  const pedido = { id, empresa_id: empresaId, conta_id: String(emp.conta_id), ano };
  // empresa liberada = sai na hora (o escritório não pede: baixa direto pelo relatório)
  if (emp.faturamento_assinado_auto) return assinarAgora(pedido, true);
  revalidatePath(CAMINHO);
  return { ok: true, mensagem: aberto ? `Já existe um pedido do faturamento de ${ano} aguardando o contador.` : `Pedido enviado. Quando o contador aprovar, o PDF assinado aparece em Faturamento assinado.` };
}

async function pedidoDaConta(id: string) {
  const perfil = await perfilAtual();
  if (!UUID.test(id)) return null;
  const { data } = await supabaseAdmin().from("pedido_assinatura").select("id, empresa_id, conta_id, ano, situacao").eq("id", id).maybeSingle();
  if (!data || !podeAssinarPelaConta(perfil, String(data.empresa_id))) return null;
  return data;
}

/** Contador aprova: gera e assina. */
export async function aprovarPedido(_: Estado, form: FormData): Promise<Estado> {
  const p = await pedidoDaConta(String(form.get("id") ?? ""));
  if (!p) return { erro: "Pedido não encontrado." };
  if (p.situacao !== "pendente" && p.situacao !== "erro") return { erro: "Este pedido já foi decidido." };
  return assinarAgora({ id: String(p.id), empresa_id: String(p.empresa_id), conta_id: String(p.conta_id), ano: Number(p.ano) }, false);
}

export async function recusarPedido(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const p = await pedidoDaConta(String(form.get("id") ?? ""));
  if (!p) return { erro: "Pedido não encontrado." };
  if (p.situacao !== "pendente") return { erro: "Este pedido já foi decidido." };
  const motivo = String(form.get("motivo") ?? "").trim().slice(0, 300);
  if (motivo.length < 3) return { erro: "Escreva o motivo da recusa (o cliente vê)." };
  await supabaseAdmin().from("pedido_assinatura").update({
    situacao: "recusado", motivo, decidido_por: perfil.usuarioId, decidido_por_nome: perfil.nome ?? perfil.email, decidido_em: new Date().toISOString(),
  }).eq("id", p.id);
  await avisarPedidoAssinado(supabaseAdmin(), String(p.id)).catch(() => null);
  revalidatePath(CAMINHO);
  return { ok: true, mensagem: "Pedido recusado. O cliente vê o motivo." };
}

/** Liga/desliga a liberação automática de uma empresa (escritório). */
export async function alterarAssinaturaAutomatica(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = String(form.get("empresa") ?? "");
  exigir(UUID.test(empresaId) && podeGerirEmpresa(perfil, empresaId), "Só o escritório muda esta opção.");
  const ligado = form.get("ligado") === "sim";
  const { error } = await supabaseAdmin().from("empresa").update({ faturamento_assinado_auto: ligado }).eq("id", empresaId);
  if (error) return { erro: /faturamento_assinado_auto/.test(error.message) ? "Rode antes o SQL 0033 no banco." : error.message };
  await auditar(supabaseAdmin(), { empresaId, acao: "faturamento_assinado_auto", entidade: "empresa", entidadeId: empresaId, depois: { faturamento_assinado_auto: ligado }, quem: perfil.usuarioId, ip: ipDe(await headers()) });
  revalidatePath(CAMINHO);
  revalidatePath(`/empresas/${empresaId}`);
  return { ok: true, mensagem: ligado ? "Liberado: o faturamento pedido pelo cliente já sai assinado." : "Desligado: os pedidos voltam a passar pelo contador." };
}
