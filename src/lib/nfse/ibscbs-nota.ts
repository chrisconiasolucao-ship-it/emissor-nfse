import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { opSimpNacDoRegime } from "@/lib/empresa/regime";
import { entradaIbsCbs } from "@/lib/fila/portas-supabase";
import { ErroCadastroDps } from "./dps-builder";
import { modoIbsCbsDaEmpresa, resolverIbsCbs, type IbsCbsDps, type ModoIbsCbs } from "./ibscbs";
import { codigo6 as seis, type EscolhaIbsCbs } from "./ibscbs-sugestao";

/**
 * IBS/CBS escolhido na hora da emissão (pedido do José, 29/12/2026): a classificação (cClassTrib) e o indicador da
 * operação (cIndOp) vêm do cadastro do serviço; se faltarem lá, a pessoa preenche na nota, sem voltar ao cadastro.
 */
type Linha = Record<string, unknown>;

const modoDoRegime = (regime: string | null | undefined): ModoIbsCbs => modoIbsCbsDaEmpresa(config().NFSE_IBSCBS_SIMPLES, opSimpNacDoRegime(regime));

/** A nota desta empresa leva IBS/CBS? Regime Normal sempre; Simples e MEI conforme NFSE_IBSCBS_SIMPLES. */
export const levaIbsCbs = (regime: string | null | undefined): boolean => modoDoRegime(regime) !== "desligado";

/** Códigos que a nota levaria agora, com as mesmas regras da emissão. erro = o que falta preencher. */
async function resolver(db: SupabaseClient, nota: Linha, regime: string | null | undefined, modo: ModoIbsCbs): Promise<{ codigos: IbsCbsDps | null } | { erro: string }> {
  if (modo === "desligado") return { codigos: null };
  const entrada = await entradaIbsCbs(db, nota, opSimpNacDoRegime(regime));
  try {
    return { codigos: resolverIbsCbs(modo, entrada) };
  } catch (e) {
    if (e instanceof ErroCadastroDps) return { erro: e.message };
    throw e;
  }
}

/** O que falta de IBS/CBS para emitir esta nota; null = nada. Confere antes da fila, para não virar nota rejeitada. */
export async function faltaIbsCbs(db: SupabaseClient, nota: Linha, regime: string | null | undefined): Promise<string | null> {
  const r = await resolver(db, nota, regime, modoDoRegime(regime));
  return "erro" in r ? r.erro : null;
}

/** Valores com que o quadro IBS e CBS da nota abre: o que foi escolhido na nota ou o do cadastro do serviço. */
export async function ibsCbsParaTela(db: SupabaseClient, nota: Linha, regime: string | null | undefined): Promise<{ cclasstrib: string | null; cindOp: string | null }> {
  const { servico } = await entradaIbsCbs(db, nota, opSimpNacDoRegime(regime));
  return { cclasstrib: servico?.cClassTrib ?? null, cindOp: servico?.cIndOp ?? null };
}

/** Campos ibscbs_* do formulário (components/campos-ibscbs-nota.tsx); null quando a tela não mostrou o quadro. */
export function ibsCbsDoFormulario(form: FormData): (EscolhaIbsCbs & { guardarEm: string | null }) | null {
  if (!form.has("ibscbs_cind_op")) return null;
  const servico = form.get("ibscbs_servico_id");
  return {
    cclasstrib: seis(form.get("ibscbs_cclasstrib")),
    cind_op: seis(form.get("ibscbs_cind_op")),
    guardarEm: form.get("ibscbs_guardar") === "on" && typeof servico === "string" && servico ? servico : null,
  };
}

/** Completa o cadastro do serviço com o que foi escolhido na nota. Só preenche o que está vazio; nunca troca o que já existe. */
export async function guardarIbsCbsNoServico(db: SupabaseClient, empresaId: string, servicoId: string, codigo: string, e: EscolhaIbsCbs): Promise<void> {
  if (!e.cclasstrib || !e.cind_op) return;
  const { data: sv } = await db.from("servico").select("codigo_tributacao_nacional, cclasstrib, cind_op").eq("empresa_id", empresaId).eq("id", servicoId).maybeSingle();
  if (!sv || String(sv.codigo_tributacao_nacional) !== codigo) return;
  const cc = seis(sv.cclasstrib);
  const io = seis(sv.cind_op);
  if ((cc && io) || (cc && cc !== e.cclasstrib) || (io && io !== e.cind_op)) return;
  const { error } = await db.from("servico").update({ cclasstrib: e.cclasstrib, cind_op: e.cind_op }).eq("empresa_id", empresaId).eq("id", servicoId);
  if (error) console.error(JSON.stringify({ acao: "guardar_ibscbs_servico", servico: servicoId, erro: error.message }));
}

/**
 * Colunas cclasstrib/cind_op para gravar na nota ou no agendamento. Só ficam na nota quando são diferentes do que o
 * cadastro e a tabela oficial já dariam: assim, corrigir o serviço depois continua valendo para as notas repetidas e agendadas.
 */
export async function colunasIbsCbs(db: SupabaseClient, nota: Linha, regime: string | null | undefined, e: EscolhaIbsCbs): Promise<EscolhaIbsCbs> {
  const r = await resolver(db, { ...nota, cclasstrib: null, cind_op: null }, regime, "grupo");
  const padrao = "codigos" in r ? r.codigos : null;
  const igual = padrao && (!e.cclasstrib || e.cclasstrib === padrao.cClassTrib) && (!e.cind_op || e.cind_op === padrao.cIndOp);
  return igual ? { cclasstrib: null, cind_op: null } : { cclasstrib: e.cclasstrib, cind_op: e.cind_op };
}

/** Linha de public.servico nas listas de escolha das janelas Editar (Repetir mês) e Agendar notas. */
export type ServicoLista = { id: string; nome: string | null; descricao: string; codigo_tributacao_nacional: string; codigo_nbs: string | null; cclasstrib: string | null; cind_op: string | null };
export const servicoIbsCbs = (s: ServicoLista) => ({ id: s.id, codigo: s.codigo_tributacao_nacional, nbs: s.codigo_nbs, cclasstrib: seis(s.cclasstrib), cindOp: seis(s.cind_op) });
