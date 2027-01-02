import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { auditar } from "@/lib/auditoria/audit";
import { dinheiro } from "@/lib/money";
import { asaas, ErroAsaas, garantirAssinatura, garantirCliente } from "./asaas";
import type { FaixaContratada } from "./regras";
import { sincronizarCobranca } from "./sincronizar";

/** Abertura da mensalidade, usada pelo dono (tela Cobrança) e pelo escritório que assina um plano (tela Planos). */
export type Cobranca = { id: string; conta_id: string; tipo: "empresa" | "escritorio"; situacao: string; pagador_nome: string; pagador_documento: string; pagador_email: string; pagador_telefone: string | null; valor: string | number; limite_empresas: number | null; valor_base: string | number | null; valor_extra: string | number | null; primeiro_vencimento: string; asaas_cliente_id: string | null; asaas_assinatura_id: string | null };
export type Pagador = { nome: string; documento: string; email: string; telefone: string | null; vencimento: string };
export type NovaCobranca = { contaId: string; tipo: "empresa" | "escritorio"; empresas: string[]; faixa: FaixaContratada | null; valor: string; trava: boolean; pagador: Pagador; quem: string };
/** gravada: a linha ficou no banco (com erro, como "criando"). recusada: o Asaas respondeu que não aceita estes dados. */
export type Aberta = { ok: true; gravada: true; id: string } | { ok: false; gravada: boolean; erro: string; id?: string; recusada?: boolean };

export const semSql = (m: string) => (/cobranca/.test(m) && /schema cache|does not exist/.test(m) ? "Rode antes os SQL 0045_cobranca.sql e 0046_faixas_cobranca.sql no banco." : m);

/** Cria (ou termina de criar) cliente e assinatura no Asaas. A referência é o id da cobrança: repetir não duplica. */
export async function ligarNoAsaas(db: SupabaseClient, c: Cobranca): Promise<void> {
  const a = asaas();
  const cliente = c.asaas_cliente_id ?? await garantirCliente(a, { nome: c.pagador_nome, documento: c.pagador_documento, email: c.pagador_email, telefone: c.pagador_telefone }, c.id);
  const assinatura = await garantirAssinatura(a, { clienteId: cliente, valor: dinheiro(c.valor), vencimento: c.primeiro_vencimento, descricao: "Mensalidade do Teu Emissor" }, c.id);
  // escritório que paga emite sem data de fim: tira a do teste grátis (0049). Falhou, a cobrança segue "criando" e dá para repetir
  if (c.tipo === "escritorio") {
    const m = await db.from("conta_modulo").upsert({ conta_id: c.conta_id, modulo: "emissor", liberado: true, ate: null, atualizado_em: new Date().toISOString() }, { onConflict: "conta_id,modulo" });
    if (m.error) throw new Error(`A assinatura foi criada, mas a emissão ainda não foi liberada: ${m.error.message}`);
  }
  const { error } = await db.from("cobranca").update({ asaas_cliente_id: cliente, asaas_assinatura_id: assinatura, situacao: "ativa" }).eq("id", c.id);
  if (error) throw new Error(error.message);
  // a conta em cortesia trava inteira no fim da data; com cobrança, quem não paga em dia trava sozinho (0045)
  const { error: e2 } = await db.from("conta").update({ situacao: "ativa", motivo_situacao: "cobrança ligada" }).eq("id", c.conta_id).eq("situacao", "teste");
  if (e2) throw new Error(`A cobrança foi criada, mas a conta continua em cortesia: ${e2.message}`);
  // a 1ª fatura pode demorar alguns segundos no Asaas; o aviso e a rotina diária completam
  await sincronizarCobranca(db, { id: c.id, asaas_assinatura_id: assinatura }, a).catch((e) => console.error(JSON.stringify({ acao: "conferir_cobranca", cobranca: c.id, erro: String(e) })));
}

export async function abrirCobranca(db: SupabaseClient, d: NovaCobranca): Promise<Aberta> {
  asaas(); // sem a chave, para antes de gravar
  const { data: c, error } = await db.from("cobranca").insert({
    conta_id: d.contaId, tipo: d.tipo, pagador_nome: d.pagador.nome, pagador_documento: d.pagador.documento, pagador_email: d.pagador.email, pagador_telefone: d.pagador.telefone,
    valor: d.valor, ...(d.faixa ?? {}), primeiro_vencimento: d.pagador.vencimento, trava_atraso: d.trava, criado_por: d.quem,
  }).select("*").single();
  if (error || !c) return { ok: false, gravada: false, erro: error?.code === "23505" ? "Este escritório já tem uma mensalidade." : semSql(error?.message ?? "não gravou a cobrança") };
  // só a empresa que paga a própria mensalidade fica ligada à cobrança; as do escritório contam sozinhas (0046)
  const l = d.empresas.length === 0 ? { error: null } : await db.from("cobranca_empresa").insert(d.empresas.map((empresa_id) => ({ empresa_id, cobranca_id: c.id })));
  if (l.error) {
    await db.from("cobranca").delete().eq("id", c.id);
    return { ok: false, gravada: false, erro: l.error.code === "23505" ? "Uma das empresas já tem quem pague. Atualize a página." : l.error.message };
  }
  await auditar(db, { empresaId: null, acao: "abrir_cobranca", entidade: "cobranca", entidadeId: c.id, depois: { tipo: d.tipo, conta_id: d.contaId, empresas: d.empresas, faixa: d.faixa, valor: d.valor, vencimento: d.pagador.vencimento, trava: d.trava }, quem: d.quem });
  try {
    await ligarNoAsaas(db, c as Cobranca);
  } catch (e) {
    return { ok: false, gravada: true, id: c.id, erro: e instanceof Error ? e.message : String(e), recusada: e instanceof ErroAsaas && e.status !== null && e.status >= 400 && e.status < 500 };
  }
  return { ok: true, gravada: true, id: c.id };
}
