"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { exigir, podeEmitir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { dispararFila } from "@/lib/fila/disparar";
import { dinheiro, lerValor } from "@/lib/money";
import { colunaObra, exigeObra, FALTA_OBRA, obraDaLinha, obraDoFormulario } from "@/lib/nfse/obra";
import { colunasIbsCbs, faltaIbsCbs, guardarIbsCbsNoServico, ibsCbsDoFormulario, levaIbsCbs } from "@/lib/nfse/ibscbs-nota";
import { copiarIbsCbs } from "@/lib/nfse/ibscbs-sugestao";
import { camposFiscaisNota, lerPercentual, TRIBUTOS_RETIDOS, type PercentuaisRetencao } from "@/lib/nfse/retencoes";
import { competenciaDe, proximaEmissao } from "@/lib/recorrentes/agenda";
import { criarNotaDaRecorrencia, type Recorrencia } from "@/lib/recorrentes/gerar";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import type { Estado } from "../notas/actions";

const pctOpc = z
  .string()
  .trim()
  .max(10)
  .optional()
  .refine((v) => {
    try {
      lerPercentual(v);
      return true;
    } catch {
      return false;
    }
  }, "percentual de retenção precisa ser maior que 0, menor que 100 e ter até 2 casas")
  .transform((v) => lerPercentual(v));

/** Desconto em reais ("1.234,56"); vazio = 0. */
const descontoOpc = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim())
  .refine((v) => {
    if (v === "") return true;
    try {
      return lerValor(v).greaterThanOrEqualTo(0);
    } catch {
      return false;
    }
  }, "desconto inválido")
  .transform((v) => (v === "" ? "0.00" : dinheiro(v)));

const schema = z
  .object({
    id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
    empresa_id: z.uuid(),
    tomador_id: z.uuid({ message: "escolha o cliente (tomador)" }),
    servico_id: z.string().optional(),
    descricao: z.string().trim().min(1, "informe a descrição").max(2000),
    valor: z.string().trim().max(30).refine((v) => {
      try {
        return lerValor(v).greaterThan(0);
      } catch {
        return false;
      }
    }, "valor inválido"),
    dia: z.coerce.number().int().min(1, "dia de 1 a 31").max(31, "dia de 1 a 31"),
    hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "hora no formato 08:00"),
    inicio: z.string().regex(/^\d{4}-\d{2}$/, "informe o mês da primeira nota"),
    fim: z.string().optional().transform((v) => (v ? v : null)).refine((v) => v === null || /^\d{4}-\d{2}$/.test(v), "mês final inválido"),
    iss_retido: z.string().optional().transform((v) => v === "on" || v === "true"),
    aliquota_iss: z.string().trim().max(10).optional().transform((v) => (v ? v : null)),
    ret_inss: pctOpc,
    ret_irrf: pctOpc,
    ret_csll: pctOpc,
    ret_pis: pctOpc,
    ret_cofins: pctOpc,
    desconto_incondicionado: descontoOpc,
    desconto_condicionado: descontoOpc,
    enviar_email: z.string().optional().transform((v) => v === "on" || v === "true"),
  })
  .refine((d) => !d.iss_retido || !!d.aliquota_iss, { message: "ISS retido exige alíquota", path: ["aliquota_iss"] })
  .refine((d) => !d.fim || d.fim >= d.inicio, { message: "o mês final precisa ser depois do mês da primeira nota", path: ["fim"] });

/** Cadastrar ou alterar uma recorrência. A mudança vale para as próximas notas; as já emitidas ficam como estão. */
export async function salvarRecorrencia(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = schema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  exigir(podeEmitir(perfil, d.empresa_id));
  const db = await supabaseServidor(); // RLS: tomador, serviço e recorrência só da empresa que a pessoa vê
  const admin = supabaseAdmin();

  const [{ data: tom }, { data: emp }] = await Promise.all([
    db.from("tomador").select("id").eq("empresa_id", d.empresa_id).eq("id", d.tomador_id).maybeSingle(),
    db.from("empresa").select("regime_iss, regime, cod_municipio").eq("id", d.empresa_id).single(),
  ]);
  if (!tom) return { erro: "Cliente (tomador) não encontrado nos cadastros desta empresa." };
  if (emp?.regime_iss === "sociedade_profissionais" && d.iss_retido) return { erro: "Esta empresa tem ISS fixo (sociedade de profissionais): o tomador não retém ISS. Desmarque o ISS retido." };

  let atual: Recorrencia | null = null;
  if (d.id) {
    const { data } = await db.from("nota_recorrente").select("*").eq("empresa_id", d.empresa_id).eq("id", d.id).maybeSingle();
    if (!data) return { erro: "Recorrência não encontrada." };
    atual = data as Recorrencia;
  }

  const campos: Record<string, unknown> = {};
  if (d.servico_id && d.servico_id !== "manter") {
    const { data: sv } = await db.from("servico").select("id, codigo_tributacao_nacional, codigo_nbs, cod_municipio_prestacao").eq("empresa_id", d.empresa_id).eq("id", d.servico_id).maybeSingle();
    if (!sv) return { erro: "Serviço não encontrado nos cadastros desta empresa." };
    Object.assign(campos, {
      servico_id: sv.id,
      codigo_tributacao_nacional: sv.codigo_tributacao_nacional,
      codigo_nbs: sv.codigo_nbs,
      cod_municipio_prestacao: sv.cod_municipio_prestacao ?? emp?.cod_municipio,
    });
  } else if (!atual) return { erro: "Escolha o serviço." };
  if (exigeObra(String(campos.codigo_tributacao_nacional ?? atual?.codigo_tributacao_nacional ?? ""))) {
    const ob = obraDoFormulario(form);
    if ("erro" in ob) return { erro: ob.erro };
    if (!ob.obra) return { erro: FALTA_OBRA };
    campos.obra = ob.obra;
  }

  const valor = dinheiro(d.valor);
  const aliquota = d.iss_retido ? lerValor(d.aliquota_iss!).toFixed(2) : null;
  const pct: PercentuaisRetencao = {};
  for (const t of TRIBUTOS_RETIDOS) pct[t] = d[`ret_${t}`];
  try {
    camposFiscaisNota({ valorServico: valor, issRetido: d.iss_retido, aliquotaIss: aliquota, pct, descontos: { incondicionado: d.desconto_incondicionado, condicionado: d.desconto_condicionado } });
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }

  const inicio = `${d.inicio}-01`;
  // IBS/CBS: falta aparece agora, e não no dia em que a nota sairia sozinha
  const ibs = levaIbsCbs(emp?.regime) ? ibsCbsDoFormulario(form) : null;
  const paraIbs = { ...(atual ?? {}), ...campos, empresa_id: d.empresa_id, competencia: inicio };
  const falta = await faltaIbsCbs(db, ibs ? { ...paraIbs, cclasstrib: ibs.cclasstrib, cind_op: ibs.cind_op } : paraIbs, emp?.regime);
  if (falta) return { erro: falta };
  if (ibs) {
    const codigo = String(campos.codigo_tributacao_nacional ?? atual?.codigo_tributacao_nacional ?? "");
    if (ibs.guardarEm) await guardarIbsCbsNoServico(db, d.empresa_id, ibs.guardarEm, codigo, ibs);
    Object.assign(campos, await colunasIbsCbs(db, paraIbs, emp?.regime, ibs));
  }
  const fim = d.fim ? `${d.fim}-01` : null;
  const hora = `${d.hora}:00`;
  const ativa = atual ? atual.ativa : true;
  const prox = proximaEmissao({ dia: d.dia, hora, inicio, fim }, new Date(), atual?.ultima_competencia ?? null);
  Object.assign(campos, {
    tomador_id: d.tomador_id,
    descricao: d.descricao,
    valor_servico: valor,
    iss_retido: d.iss_retido,
    aliquota_iss: aliquota,
    ...Object.fromEntries(TRIBUTOS_RETIDOS.map((t) => [`pct_ret_${t}`, pct[t] ?? null])),
    desconto_incondicionado: d.desconto_incondicionado,
    desconto_condicionado: d.desconto_condicionado,
    dia: d.dia,
    hora,
    inicio,
    fim,
    enviar_email: d.enviar_email,
    proxima_em: ativa ? prox?.em.toISOString() ?? null : null,
  });

  if (atual) {
    const { error } = await admin.from("nota_recorrente").update(campos).eq("empresa_id", d.empresa_id).eq("id", atual.id);
    if (error) return { erro: error.message };
  } else {
    const { error } = await admin.from("nota_recorrente").insert({ ...campos, empresa_id: d.empresa_id, criado_por: perfil.usuarioId });
    if (error) return { erro: error.message };
  }
  revalidatePath("/agendadas");
  const quando = prox ? `A próxima nota sai em ${prox.em.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.` : "Não há próxima nota: o mês final já passou.";
  return { ok: true, mensagem: `Recorrência salva. ${ativa ? quando : "Ela está pausada."}` };
}

async function lerRecorrencia(form: FormData) {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const id = z.uuid().parse(form.get("id"));
  exigir(podeEmitir(perfil, empresaId));
  const { data } = await (await supabaseServidor()).from("nota_recorrente").select("*").eq("empresa_id", empresaId).eq("id", id).maybeSingle();
  return { perfil, empresaId, rec: data as Recorrencia | null };
}

/** Pausar (não emite mais até retomar) ou retomar (agenda a próxima a partir de agora). */
export async function pausarOuRetomar(form: FormData): Promise<void> {
  const { empresaId, rec } = await lerRecorrencia(form);
  if (rec) {
    const ativa = form.get("acao") === "retomar";
    const prox = ativa ? proximaEmissao({ dia: rec.dia, hora: rec.hora, inicio: rec.inicio, fim: rec.fim }, new Date(), rec.ultima_competencia) : null;
    await supabaseAdmin().from("nota_recorrente").update({ ativa, proxima_em: prox?.em.toISOString() ?? null }).eq("empresa_id", empresaId).eq("id", rec.id);
  }
  revalidatePath("/agendadas");
  const voltar = String(form.get("voltar") ?? "");
  redirect(voltar.startsWith("/agendadas/acompanhar") ? voltar : "/agendadas");
}

/** Emitir agora a nota deste mês (ex.: cadastrou depois do dia, ou a nota do mês foi corrigida). Nunca duplica. */
export async function emitirAgora(_: Estado, form: FormData): Promise<Estado> {
  const { perfil, empresaId, rec } = await lerRecorrencia(form);
  if (!rec) return { erro: "Recorrência não encontrada." };
  const agora = new Date();
  const competencia = competenciaDe(agora);
  if (competencia < rec.inicio) return { erro: "Esta recorrência só começa depois deste mês." };
  if (rec.fim && competencia > rec.fim) return { erro: "Esta recorrência já terminou." };
  const admin = supabaseAdmin();
  const res = await criarNotaDaRecorrencia(admin, rec, competencia, perfil.usuarioId);
  if ("erro" in res) return { erro: res.erro };
  if (res.jaExistia) return { erro: "A nota deste mês já foi criada. Veja em Notas geradas, logo abaixo." };
  const prox = rec.ativa ? proximaEmissao({ dia: rec.dia, hora: rec.hora, inicio: rec.inicio, fim: rec.fim }, agora, competencia) : null;
  await admin
    .from("nota_recorrente")
    .update({ ultima_competencia: competencia, ultima_nota_id: res.notaId, ultimo_erro: null, ultimo_erro_em: null, ...(rec.ativa ? { proxima_em: prox?.em.toISOString() ?? null } : {}) })
    .eq("empresa_id", empresaId)
    .eq("id", rec.id);
  await dispararFila();
  revalidatePath("/agendadas");
  return { ok: true, mensagem: "Nota deste mês enviada para a fila de emissão." };
}

/** Excluir só recorrência sem nota gerada; com notas, a pessoa pausa (o histórico fica). */
export async function excluirRecorrencia(form: FormData): Promise<void> {
  const { empresaId, rec } = await lerRecorrencia(form);
  if (rec) {
    const admin = supabaseAdmin();
    const { count } = await admin.from("nota").select("id", { count: "exact", head: true }).eq("empresa_id", empresaId).eq("recorrencia_id", rec.id);
    if (!count) await admin.from("nota_recorrente").delete().eq("empresa_id", empresaId).eq("id", rec.id);
  }
  revalidatePath("/agendadas");
  redirect("/agendadas");
}

const agendarSchema = z.object({
  empresa_id: z.uuid(),
  dia: z.coerce.number({ message: "informe o dia do mês" }).int().min(1, "dia de 1 a 31").max(31, "dia de 1 a 31"),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "informe o horário (ex.: 08:00)"),
  fim: z.string().optional().transform((v) => (v ? v : null)).refine((v) => v === null || /^\d{4}-\d{2}$/.test(v), "mês final inválido"),
  // primeiro mês (pedido do José, 04/12/2026): agendando no dia 20, as notas do mês já saíram; começa no mês seguinte
  inicio: z.string().optional().transform((v) => (v ? v : null)).refine((v) => v === null || /^\d{4}-\d{2}$/.test(v), "primeiro mês inválido"),
  enviar_email: z.string().optional().transform((v) => v === "on" || v === "true"),
});

/**
 * Agendar a partir da tela Repetir mês (pedido do José, 04/12/2026): cada rascunho marcado, já ajustado, vira uma
 * recorrência com os dados dele. O próprio rascunho fica ligado à recorrência e vai para a fila no dia e hora
 * marcados deste mês; nos meses seguintes, a nota é criada igual a ele.
 */
export async function agendarRascunhos(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = agendarSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  exigir(podeEmitir(perfil, d.empresa_id));
  const ids = [...new Set(form.getAll("nota").map(String))].filter((v) => z.uuid().safeParse(v).success);
  if (ids.length === 0) return { erro: "Marque pelo menos um rascunho para agendar." };
  const db = await supabaseServidor();
  const { data: notas } = await db
    .from("nota")
    .select("*, tomador:tomador(nome)")
    .eq("empresa_id", d.empresa_id)
    .in("id", ids)
    .in("situacao", ["rascunho", "rejeitada"]);
  const { data: emp } = await db.from("empresa").select("regime").eq("id", d.empresa_id).single();
  const admin = supabaseAdmin();
  const hora = `${d.hora}:00`;
  const agora = new Date();
  let agendadas = 0;
  let apagados = 0;
  const paradas: string[] = [];
  const quando: string[] = [];
  for (const n of (notas ?? []) as Record<string, unknown>[]) {
    const nome = (n.tomador as { nome: string } | null)?.nome ?? "nota";
    if (n.recorrencia_id) { paradas.push(`${nome}: já está agendada`); continue; }
    if (!n.tomador_id || !n.codigo_tributacao_nacional || !n.cod_municipio_prestacao || !n.valor_servico || !n.competencia) {
      paradas.push(`${nome}: rascunho incompleto (abra em Editar)`);
      continue;
    }
    if (exigeObra(String(n.codigo_tributacao_nacional)) && !obraDaLinha(n.obra)) { paradas.push(`${nome}: faltam os Dados da obra (abra em Editar)`); continue; }
    const faltaIbs = await faltaIbsCbs(db, n, emp?.regime);
    if (faltaIbs) { paradas.push(`${nome}: ${faltaIbs} (abra em Editar)`); continue; }
    const competenciaRascunho = String(n.competencia);
    const inicio = d.inicio ? `${d.inicio}-01` : competenciaRascunho;
    if (inicio < competenciaRascunho) { paradas.push(`${nome}: o primeiro mês é antes da competência do rascunho`); continue; }
    const depois = inicio > competenciaRascunho; // começa depois: o rascunho deste mês não vira nota agendada
    const fim = d.fim ? `${d.fim}-01` : null;
    if (fim && fim < inicio) { paradas.push(`${nome}: o mês final é antes do primeiro mês`); continue; }
    const prox = proximaEmissao({ dia: d.dia, hora, inicio, fim }, agora);
    const { data: rec, error } = await admin
      .from("nota_recorrente")
      .insert({
        empresa_id: d.empresa_id,
        tomador_id: n.tomador_id,
        servico_id: n.servico_id ?? null,
        codigo_tributacao_nacional: n.codigo_tributacao_nacional,
        codigo_nbs: n.codigo_nbs ?? null,
        descricao: n.descricao,
        cod_municipio_prestacao: n.cod_municipio_prestacao,
        valor_servico: n.valor_servico,
        iss_retido: Boolean(n.iss_retido),
        aliquota_iss: n.iss_retido ? n.aliquota_iss : null,
        ...Object.fromEntries(TRIBUTOS_RETIDOS.map((t) => [`pct_ret_${t}`, n[`pct_ret_${t}`] ?? null])),
        desconto_incondicionado: n.desconto_incondicionado ?? 0,
        desconto_condicionado: n.desconto_condicionado ?? 0,
        ...colunaObra(String(n.codigo_tributacao_nacional), n.obra),
        ...copiarIbsCbs(n),
        dia: d.dia,
        hora,
        inicio,
        fim,
        enviar_email: d.enviar_email,
        proxima_em: prox?.em.toISOString() ?? null,
        criado_por: perfil.usuarioId,
      })
      .select("id")
      .single();
    if (error) { paradas.push(`${nome}: ${error.message}`); continue; }
    agendadas++;
    if (depois) {
      // a nota deste mês já foi feita: o rascunho era só o molde e sai da lista (não vai para a Receita)
      if (n.situacao === "rascunho") {
        await admin.from("nota").delete().eq("empresa_id", d.empresa_id).eq("id", String(n.id)).eq("situacao", "rascunho");
        apagados++;
      }
      continue;
    }
    await admin.from("nota").update({ recorrencia_id: rec.id }).eq("empresa_id", d.empresa_id).eq("id", String(n.id));
    // a hora deste mês já passou: o rascunho fica para emitir à mão, e a recorrência começa no mês seguinte
    if (prox && prox.competencia !== inicio) quando.push(`${nome} (o dia ${d.dia} de ${inicio.slice(5, 7)}/${inicio.slice(0, 4)} já passou: emita este rascunho agora; a recorrência começa em ${prox.competencia.slice(5, 7)}/${prox.competencia.slice(0, 4)})`);
  }
  revalidatePath("/notas/repetir");
  revalidatePath("/notas/planilha");
  revalidatePath("/agendadas");
  const partes = [agendadas === 1 ? "1 nota agendada." : `${agendadas} notas agendadas.`];
  if (agendadas > 0) partes.push(`Saem todo mês ${d.dia >= 29 ? `no dia ${d.dia} (ou no último dia do mês)` : `no dia ${d.dia}`} às ${d.hora}. Acompanhe em Agendar notas.`);
  if (d.inicio && agendadas > 0) partes.push(`A primeira sai em ${d.inicio.slice(5, 7)}/${d.inicio.slice(0, 4)}.`);
  if (apagados > 0) partes.push(apagados === 1 ? "O rascunho deste mês foi tirado da lista, porque a nota agendada começa depois." : `Os ${apagados} rascunhos deste mês foram tirados da lista, porque as notas agendadas começam depois.`);
  if (quando.length) partes.push(`Atenção: ${quando.join("; ")}.`);
  if (paradas.length) partes.push(`Não agendadas: ${paradas.join("; ")}.`);
  return agendadas > 0 ? { ok: true, mensagem: partes.join(" ") } : { erro: partes.join(" ") };
}
