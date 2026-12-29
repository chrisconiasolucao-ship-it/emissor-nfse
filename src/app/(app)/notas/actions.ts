"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auditar, ipDe, logSeguranca } from "@/lib/auditoria/audit";
import { eEscritorio, exigir, podeBuscarEBaixar, podeCancelarOuSubstituir, podeEmitir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { config } from "@/lib/config";
import { abrirCertificadoDaEmpresa } from "@/lib/fila/portas-supabase";
import { mensagemDuplicidade, parecidas, type NotaComparavel } from "@/lib/importacao/duplicidade";
import { lerPlanilha, PlanilhaGrandeDemais, PlanilhaInvalida, sha256, type LinhaNota } from "@/lib/importacao/planilha";
import { competenciaAtual, repetirEscolhidas } from "@/lib/importacao/repetir-mes";
import { dinheiro, lerValor } from "@/lib/money";
import { type CodigoCancelamento } from "@/lib/nfse/evento-builder";
import { aprenderDaNfse, guardarServico } from "@/lib/cadastros/aprender";
import { cancelarNaReceita } from "@/lib/fila/cancelamento";
import { dispararFila } from "@/lib/fila/disparar";
import { colunasIbsCbs, faltaIbsCbs, guardarIbsCbsNoServico, ibsCbsDoFormulario, levaIbsCbs } from "@/lib/nfse/ibscbs-nota";
import { camposFiscaisNota, lerPercentual, TRIBUTOS_RETIDOS, type PercentuaisRetencao } from "@/lib/nfse/retencoes";
import { colunaObra, exigeObra, FALTA_OBRA, obraDaLinha, obraDoFormulario } from "@/lib/nfse/obra";
import { impedimentoApagar } from "@/lib/notas/apagar";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";

export type Estado = { ok?: boolean; erro?: string; confirmar?: string; mensagem?: string; erros?: { linha: number; campo: string; mensagem: string }[] };

const txt = (max = 255) => z.string().trim().max(max);
const opc = (max = 255) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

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

const notaSchema = z
  .object({
    id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
    empresa_id: z.uuid(),
    tomador_tipo: z.enum(["CPF", "CNPJ"]),
    tomador_documento: txt(20).transform((v) => v.replace(/\D/g, "")),
    tomador_nome: txt(300).min(1, "informe o nome do tomador"),
    tomador_email: opc(),
    tomador_cep: opc(9),
    tomador_cod_municipio: opc(7),
    tomador_logradouro: opc(),
    tomador_numero: opc(60),
    tomador_complemento: opc(),
    tomador_bairro: opc(),
    codigo_tributacao_nacional: txt(6).regex(/^\d{6}$/, "código de tributação com 6 dígitos"),
    codigo_nbs: opc(9),
    descricao: txt(2000).min(1, "informe a descrição"),
    cod_municipio_prestacao: txt(7).regex(/^\d{7}$/, "escolha o município da prestação na lista"),
    valor: txt(30).refine((v) => {
      try {
        return lerValor(v).greaterThan(0);
      } catch {
        return false;
      }
    }, "valor inválido"),
    competencia: txt(7).regex(/^\d{4}-\d{2}$/, "competência AAAA-MM"),
    iss_retido: z.string().optional().transform((v) => v === "on" || v === "true"),
    aliquota_iss: opc(10),
    ret_inss: pctOpc,
    ret_irrf: pctOpc,
    ret_csll: pctOpc,
    ret_pis: pctOpc,
    ret_cofins: pctOpc,
    desconto_incondicionado: descontoOpc,
    desconto_condicionado: descontoOpc,
    origem: z.enum(["avulsa", "modelo"]).default("avulsa"),
    documento_origem_id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
    nota_substituida_id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
    codigo_motivo_substituicao: z.enum(["01", "02", "03", "04", "05", "99"]).optional().or(z.literal("").transform(() => undefined)),
    motivo_substituicao: opc(255),
    servico_id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
    guardar_servico: z.string().optional().transform((v) => v === "on" || v === "true"),
    acao: z.enum(["rascunho", "emitir"]),
    confirmar_duplicidade: z.string().optional().transform((v) => v === "sim"),
  })
  .refine((d) => !d.iss_retido || !!d.aliquota_iss, { message: "ISS retido exige alíquota", path: ["aliquota_iss"] })
  .refine((d) => !d.nota_substituida_id || (d.codigo_motivo_substituicao && (d.motivo_substituicao ?? "").length >= 15), {
    message: "substituição exige código e motivo com pelo menos 15 caracteres",
    path: ["motivo_substituicao"],
  });

async function garantirTomador(db: Awaited<ReturnType<typeof supabaseServidor>>, empresaId: string, t: LinhaNota["tomador"]): Promise<string> {
  const linha = {
    empresa_id: empresaId,
    tipo_documento: t.tipoDocumento,
    documento: t.documento,
    nome: t.nome,
    email: t.email,
    cep: t.endereco?.cep ?? null,
    cod_municipio: t.endereco?.codMunicipio ?? null,
    logradouro: t.endereco?.logradouro ?? null,
    numero: t.endereco?.numero ?? null,
    complemento: t.endereco?.complemento ?? null,
    bairro: t.endereco?.bairro ?? null,
  };
  const { data, error } = await db.from("tomador").upsert(linha, { onConflict: "empresa_id,tipo_documento,documento" }).select("id").single();
  if (error) throw new Error(`tomador: ${error.message}`);
  return String(data.id);
}

async function avisarSeCliente(perfil: Awaited<ReturnType<typeof perfilAtual>>, empresaId: string, notaId: string, mensagem: string) {
  if (eEscritorio(perfil)) return;
  await supabaseAdmin().rpc("fn_avisar", { p_empresa_id: empresaId, p_tipo: "emissao_cliente", p_nota_id: notaId, p_mensagem: mensagem, p_quem: perfil.usuarioId });
}

/** Rascunho e envio para a fila (AT-022 duplicidade; o banco confere a completude). */
export async function salvarNota(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = notaSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  exigir(podeEmitir(perfil, d.empresa_id));
  const comObra = exigeObra(d.codigo_tributacao_nacional);
  const ob = comObra ? obraDoFormulario(form) : { obra: null };
  if ("erro" in ob) return { erro: ob.erro };
  if (comObra && !ob.obra && d.acao === "emitir") return { erro: FALTA_OBRA };
  const db = await supabaseServidor();

  const tomadorId = await garantirTomador(db, d.empresa_id, {
    tipoDocumento: d.tomador_tipo,
    documento: d.tomador_documento,
    nome: d.tomador_nome,
    email: d.tomador_email,
    endereco:
      d.tomador_cep && d.tomador_cod_municipio && d.tomador_logradouro
        ? { cep: d.tomador_cep.replace(/\D/g, ""), codMunicipio: d.tomador_cod_municipio, logradouro: d.tomador_logradouro, numero: d.tomador_numero ?? "S/N", complemento: d.tomador_complemento, bairro: d.tomador_bairro ?? "NÃO INFORMADO" }
        : null,
  });
  const valor = dinheiro(d.valor);
  const competencia = `${d.competencia}-01`;
  const { data: emp } = await db.from("empresa").select("regime_iss, regime").eq("id", d.empresa_id).single();
  if (emp?.regime_iss === "sociedade_profissionais" && d.iss_retido) {
    return { erro: "Esta empresa tem ISS fixo (sociedade de profissionais): o tomador não retém ISS. Desmarque o ISS retido." };
  }
  const pct: PercentuaisRetencao = {};
  for (const t of TRIBUTOS_RETIDOS) pct[t] = d[`ret_${t}`];
  let fiscais;
  try {
    fiscais = camposFiscaisNota({ valorServico: valor, issRetido: d.iss_retido, aliquotaIss: d.iss_retido ? d.aliquota_iss : null, pct, descontos: { incondicionado: d.desconto_incondicionado, condicionado: d.desconto_condicionado } });
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
  const ibs = levaIbsCbs(emp?.regime) ? ibsCbsDoFormulario(form) : null;
  const paraIbs = { empresa_id: d.empresa_id, servico_id: d.servico_id ?? null, codigo_tributacao_nacional: d.codigo_tributacao_nacional, codigo_nbs: d.codigo_nbs, competencia };
  if (d.acao === "emitir") {
    // antes de gravar: com erro a pessoa completa na mesma tela, sem deixar rascunho sobrando
    const falta = await faltaIbsCbs(db, { ...paraIbs, cclasstrib: ibs?.cclasstrib, cind_op: ibs?.cind_op }, emp?.regime);
    if (falta) return { erro: falta };
  }
  if (ibs?.guardarEm) await guardarIbsCbsNoServico(db, d.empresa_id, ibs.guardarEm, d.codigo_tributacao_nacional, ibs);
  // serviço novo digitado na nota entra no cadastro (sem duplicar código + descrição)
  if (d.guardar_servico && !d.servico_id) {
    await guardarServico(db, d.empresa_id, {
      codigo_tributacao_nacional: d.codigo_tributacao_nacional,
      codigo_nbs: d.codigo_nbs,
      descricao: d.descricao,
      cod_municipio_prestacao: d.cod_municipio_prestacao,
      iss_retido: d.iss_retido,
      aliquota_iss: d.iss_retido ? lerValor(d.aliquota_iss!).toFixed(2) : null,
      ...Object.fromEntries(TRIBUTOS_RETIDOS.map((t) => [`pct_ret_${t}`, pct[t] ?? null])),
      valor_padrao: valor,
      ...(ibs ? { cclasstrib: ibs.cclasstrib, cind_op: ibs.cind_op } : {}),
      origem: "nota",
    }).catch((e) => console.error(JSON.stringify({ acao: "guardar_servico", erro: e instanceof Error ? e.message : String(e) })));
  }
  const campos = {
    empresa_id: d.empresa_id,
    origem: d.origem,
    tomador_id: tomadorId,
    servico_id: d.servico_id ?? null,
    codigo_tributacao_nacional: d.codigo_tributacao_nacional,
    codigo_nbs: d.codigo_nbs,
    descricao: d.descricao,
    cod_municipio_prestacao: d.cod_municipio_prestacao,
    valor_servico: valor,
    competencia,
    iss_retido: d.iss_retido,
    aliquota_iss: d.iss_retido ? lerValor(d.aliquota_iss!).toFixed(2) : null,
    ...fiscais,
    documento_origem_id: d.documento_origem_id ?? null,
    codigo_motivo_substituicao: d.codigo_motivo_substituicao ?? null,
    motivo_substituicao: d.motivo_substituicao,
    ...colunaObra(d.codigo_tributacao_nacional, ob.obra),
    ...(ibs ? await colunasIbsCbs(db, paraIbs, emp?.regime, ibs) : {}),
  };

  let id = d.id;
  if (id) {
    const { error } = await db.from("nota").update({ ...campos, situacao: "rascunho" }).eq("empresa_id", d.empresa_id).eq("id", id);
    if (error) return { erro: error.message };
  } else {
    const { data, error } = await db.from("nota").insert({ ...campos, nota_substituida_id: d.nota_substituida_id ?? null }).select("id").single();
    if (error) return { erro: error.message };
    id = String(data.id);
  }

  if (d.acao === "emitir") {
    const r2 = await enfileirar(db, perfil, d.empresa_id, id, d.confirmar_duplicidade);
    if (r2) return r2;
  }
  revalidatePath("/notas");
  redirect(`/notas/${id}`);
}

type Db = Awaited<ReturnType<typeof supabaseServidor>>;

/** Rascunho → fila, com o aviso de nota parecida (AT-022). Devolve Estado só quando para. */
async function enfileirar(db: Db, perfil: Awaited<ReturnType<typeof perfilAtual>>, empresaId: string, id: string, confirmado: boolean, disparar = true): Promise<Estado | null> {
  const { data: n, error: e0 } = await db.from("nota").select("*").eq("empresa_id", empresaId).eq("id", id).single();
  if (e0 || !n) return { erro: "Nota não encontrada." };
  if (n.situacao !== "rascunho" && n.situacao !== "rejeitada") return { erro: "Esta nota já foi enviada." };
  if (exigeObra(n.codigo_tributacao_nacional) && !obraDaLinha(n.obra)) return { erro: `${FALTA_OBRA} Abra a nota em Editar e preencha.` };
  const { data: emp } = await db.from("empresa").select("regime").eq("id", empresaId).single();
  const falta = await faltaIbsCbs(db, n, emp?.regime);
  if (falta) return { erro: falta };
  const { data: outras } = await db
    .from("nota")
    .select("id, empresa_id, tomador_id, valor_servico, descricao, competencia, situacao")
    .eq("empresa_id", empresaId)
    .eq("tomador_id", n.tomador_id)
    .eq("competencia", n.competencia);
  const iguais = parecidas(
    { id, empresaId, tomadorId: n.tomador_id, valorServico: n.valor_servico, descricao: n.descricao, competencia: n.competencia },
    ((outras ?? []) as Record<string, unknown>[]).map(
      (o): NotaComparavel => ({ id: String(o.id), empresaId: String(o.empresa_id), tomadorId: String(o.tomador_id), valorServico: String(o.valor_servico), descricao: String(o.descricao), competencia: String(o.competencia), situacao: String(o.situacao) }),
    ),
  );
  if (iguais.length > 0 && !confirmado) return { confirmar: mensagemDuplicidade(iguais.length), mensagem: id };
  const { error } = await db.from("nota").update({ situacao: "na_fila", duplicidade_confirmada: iguais.length > 0 }).eq("empresa_id", empresaId).eq("id", id);
  if (error) return { erro: error.message };
  await avisarSeCliente(perfil, empresaId, id, `Nota enviada para emissão por ${perfil.email ?? "cliente"}: R$ ${n.valor_servico}.`);
  if (disparar) await dispararFila();
  return null;
}

export async function emitirRascunho(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const id = z.uuid().parse(form.get("id"));
  exigir(podeEmitir(perfil, empresaId));
  const r = await enfileirar(await supabaseServidor(), perfil, empresaId, id, form.get("confirmar_duplicidade") === "sim");
  if (r) return r;
  revalidatePath("/notas");
  redirect(`/notas/${id}`);
}

const notasApagar = z.array(z.object({ id: z.uuid(), empresaId: z.uuid() })).min(1).max(500);

/**
 * Apaga rascunhos e notas rejeitadas (pedido do José, 29/12/2026). Nota emitida nunca sai: o banco recusa (0005). A
 * rejeitada volta a rascunho e então é apagada, pelas mesmas travas da tela. A trilha de auditoria guarda a nota apagada.
 */
export async function apagarNotas(itens: { id: string; empresaId: string }[]): Promise<Estado> {
  const perfil = await perfilAtual();
  const lista = notasApagar.safeParse(itens);
  if (!lista.success) return { erro: "Marque pelo menos uma nota (até 500 por vez)." };
  for (const e of new Set(lista.data.map((i) => i.empresaId))) exigir(podeEmitir(perfil, e));
  const db = await supabaseServidor();
  const admin = supabaseAdmin();

  /** null = apagada; texto = por que ficou */
  const apagar = async ({ id, empresaId }: { id: string; empresaId: string }): Promise<string | null> => {
    const { data: n, error: e0 } = await db.from("nota").select("situacao, codigo_rejeicao, competencia, recorrencia_id, tomador:tomador(nome)").eq("empresa_id", empresaId).eq("id", id).maybeSingle();
    if (e0) return `uma nota: ${e0.message}`;
    if (!n) return null; // já tinha sido apagada
    const nome = (n.tomador as unknown as { nome: string } | null)?.nome ?? "nota sem tomador";
    const { data: recorrencia, error: e1 } = n.recorrencia_id
      ? await db.from("nota_recorrente").select("ativa, proxima_em").eq("empresa_id", empresaId).eq("id", n.recorrencia_id).maybeSingle()
      : { data: null, error: null };
    if (e1) return `${nome}: ${e1.message}`;
    const motivo = impedimentoApagar({ ...n, recorrencia });
    if (motivo) return `${nome}: ${motivo}`;
    if (n.situacao === "rejeitada") {
      const { error } = await db.from("nota").update({ situacao: "rascunho" }).eq("empresa_id", empresaId).eq("id", id).eq("situacao", "rejeitada");
      if (error) return `${nome}: ${error.message}`;
    }
    // boleto anexado à nota não se perde: volta para "conferir", em Vincular boletos
    const { error: e2 } = await admin.from("boleto").update({ situacao: "conferir", nota_id: null, motivo: "a nota deste boleto foi apagada" }).eq("empresa_id", empresaId).eq("nota_id", id).neq("situacao", "descartado");
    const { error: e3 } = await admin.from("boleto").update({ nota_id: null }).eq("empresa_id", empresaId).eq("nota_id", id).eq("situacao", "descartado");
    if (e2 || e3) return `${nome}: ${(e2 ?? e3)!.message}`;
    const { data: saiu, error } = await db.from("nota").delete().eq("empresa_id", empresaId).eq("id", id).eq("situacao", "rascunho").select("id");
    if (error) return `${nome}: ${error.message}`;
    return saiu.length ? null : `${nome}: a nota mudou de situação enquanto era apagada. Atualize a página`;
  };

  const ficaram: string[] = [];
  for (let i = 0; i < lista.data.length; i += 8) {
    for (const r of await Promise.all(lista.data.slice(i, i + 8).map(apagar))) if (r) ficaram.push(r);
  }
  for (const t of ["/notas", "/painel", "/empresas", "/agendadas"]) revalidatePath(t, "layout");
  const n = lista.data.length - ficaram.length;
  const feito = n === 0 ? "" : n === 1 ? "1 nota apagada. " : `${n} notas apagadas. `;
  if (ficaram.length) return { erro: `${feito}Não ${ficaram.length === 1 ? "foi apagada" : "foram apagadas"}: ${ficaram.slice(0, 10).join("; ")}${ficaram.length > 10 ? `; e mais ${ficaram.length - 10}` : ""}.` };
  return { ok: true, mensagem: feito.trim() };
}

/** Cancelamento (AT-014, AT-015, AT-016): só escritório ou admin do cliente; o banco confere de novo. */
const cancelarSchema = z.object({
  empresa_id: z.uuid(),
  id: z.uuid(),
  codigo_motivo: z.enum(["1", "2", "9"]),
  motivo: z.string().trim().min(15, "o motivo precisa ter pelo menos 15 caracteres").max(255),
});

export async function cancelarNota(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = cancelarSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  if (!podeCancelarOuSubstituir(perfil, d.empresa_id)) return { erro: "Só o escritório ou o administrador da empresa pode cancelar nota." };
  const db = await supabaseServidor();
  const { data: nota } = await db.from("nota").select("chave_acesso, situacao").eq("empresa_id", d.empresa_id).eq("id", d.id).single();
  if (!nota || nota.situacao !== "autorizada" || !nota.chave_acesso) return { erro: "Só nota autorizada pode ser cancelada." };

  const admin = supabaseAdmin();
  const ip = ipDe(await headers());
  const cert = await abrirCertificadoDaEmpresa(admin, d.empresa_id);
  await logSeguranca(admin, { evento: "uso_certificado", usuarioId: perfil.usuarioId, email: perfil.email, ip, empresaId: d.empresa_id, alvo: d.id, detalhe: { acao: "cancelamento" } });
  await auditar(admin, { empresaId: d.empresa_id, acao: "uso_certificado", entidade: "nota", entidadeId: d.id, depois: { acao: "cancelamento", certificado_sha256: cert.aberto.sha256 }, quem: perfil.usuarioId, ip });
  const res = await cancelarNaReceita(admin, { empresaId: d.empresa_id, notaId: d.id, codigoMotivo: d.codigo_motivo as CodigoCancelamento, motivo: d.motivo, quem: perfil.usuarioId, ip });
  if (!res.ok) return { erro: res.erro };
  revalidatePath(`/notas/${d.id}`);
  return { ok: true, mensagem: "Nota cancelada." };
}

/** Planilha (AT-017, AT-018, AT-031): até 30 linhas, cada linha vira uma nota na fila. */
export async function importarPlanilha(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = String(form.get("empresa_id"));
  exigir(podeEmitir(perfil, empresaId));
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Escolha a planilha." };
  if (arquivo.size > 2 * 1024 * 1024) return { erro: "Planilha maior que 2 MB." };
  const buf = Buffer.from(await arquivo.arrayBuffer());
  let lida;
  try {
    lida = await lerPlanilha(buf, arquivo.name, config().PLANILHA_MAX_LINHAS);
  } catch (e) {
    if (e instanceof PlanilhaGrandeDemais || e instanceof PlanilhaInvalida) return { erro: e.message };
    throw e;
  }
  if (lida.erros.length > 0) return { erro: "A planilha tem erros; nada foi importado. Corrija e envie de novo.", erros: lida.erros };

  const deObra = lida.linhas.find((l) => exigeObra(l.codigoTributacaoNacional));
  if (deObra) return { erro: `Linha ${deObra.linha}: este serviço exige os Dados da obra, que a planilha não tem. Emita essa nota pela Nova nota. Nada foi importado.` };

  const admin = supabaseAdmin();
  const caminho = `${empresaId}/planilhas/${lida.sha256}.${arquivo.name.toLowerCase().endsWith(".csv") ? "csv" : "xlsx"}`;
  // arquivo primeiro (sem sobrescrever), depois o documento: o UNIQUE do SHA-256 recusa a 2ª importação
  const up = await admin.storage.from("documentos").upload(caminho, buf, { contentType: arquivo.type || "application/octet-stream", upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) return { erro: `Storage: ${up.error.message}` };
  const doc = await admin.from("documento").insert({ empresa_id: empresaId, tipo: "planilha", storage_path: caminho, sha256: lida.sha256, tamanho: buf.length, content_type: arquivo.type || "application/octet-stream", nome_original: arquivo.name, criado_por: perfil.usuarioId }).select("id").single();
  if (doc.error?.code === "23505") return { erro: "Esta planilha já foi importada. Nada novo foi importado." };
  if (doc.error) return { erro: doc.error.message };
  const imp = await admin.from("importacao").insert({ empresa_id: empresaId, tipo: "planilha", documento_id: doc.data.id, linhas: lida.linhas.length, criado_por: perfil.usuarioId }).select("id").single();
  if (imp.error) return { erro: imp.error.code === "23505" ? "Esta planilha já foi importada. Nada novo foi importado." : imp.error.message };

  const { data: emp } = await admin.from("empresa").select("cod_municipio, regime_iss").eq("id", empresaId).single();
  if (emp?.regime_iss === "sociedade_profissionais") {
    const l = lida.linhas.find((x) => x.issRetido);
    if (l) return { erro: `Linha ${l.linha}: esta empresa tem ISS fixo e o tomador não retém ISS. Use N em iss_retido. Nada foi enviado para a fila.` };
  }
  const db = await supabaseServidor();
  let criadas = 0;
  for (const l of lida.linhas) {
    const tomadorId = await garantirTomador(db, empresaId, l.tomador);
    const { data: n, error } = await admin
      .from("nota")
      .insert({
        empresa_id: empresaId,
        situacao: "na_fila",
        origem: "planilha",
        tomador_id: tomadorId,
        codigo_tributacao_nacional: l.codigoTributacaoNacional,
        codigo_nbs: l.codigoNbs,
        descricao: l.descricao,
        cod_municipio_prestacao: emp?.cod_municipio,
        valor_servico: l.valorServico,
        competencia: l.competencia,
        iss_retido: l.issRetido,
        aliquota_iss: l.aliquotaIss,
        ...camposFiscaisNota({ valorServico: l.valorServico, issRetido: l.issRetido, aliquotaIss: l.aliquotaIss, pct: l.retencoes }),
        documento_origem_id: doc.data.id,
        importacao_id: imp.data.id,
        criado_por: perfil.usuarioId,
      })
      .select("id")
      .single();
    if (error) return { erro: `Linha ${l.linha}: ${error.message}. ${criadas} nota(s) já foram para a fila.` };
    criadas++;
    if (criadas === 1) await avisarSeCliente(perfil, empresaId, String(n.id), `Planilha ${arquivo.name} importada por ${perfil.email ?? "cliente"}: ${lida.linhas.length} nota(s).`);
  }
  await admin.from("importacao").update({ notas_criadas: criadas }).eq("empresa_id", empresaId).eq("id", imp.data.id);
  if (criadas > 0) await dispararFila();
  revalidatePath("/notas");
  return { ok: true, mensagem: `${criadas} nota(s) foram para a fila de emissão.` };
}

/**
 * Repetir o mês anterior (AT-020): as notas escolhidas na tela viram rascunhos "a conferir" na competência
 * nova. Nada vai para a Receita aqui.
 */
export async function repetirMesAnterior(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeEmitir(perfil, empresaId));
  const mes = String(form.get("competencia") || competenciaAtual().slice(0, 7));
  if (!/^\d{4}-\d{2}$/.test(mes)) return { erro: "Competência inválida." };
  const chaves = form.getAll("chave").map(String).filter((c) => /^[nd]:[0-9a-f-]{36}$/.test(c));
  if (chaves.length === 0) return { erro: "Marque pelo menos uma nota para repetir." };
  let r;
  try {
    r = await repetirEscolhidas(supabaseAdmin(), empresaId, `${mes}-01`, chaves, perfil.usuarioId);
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath("/notas");
  revalidatePath("/notas/repetir");
  const partes = [r.criadas === 1 ? "1 rascunho criado." : `${r.criadas} rascunhos criados.`];
  if (r.jaRepetidas) partes.push(`${r.jaRepetidas} já tinham sido repetidas neste mês e ficaram de fora.`);
  if (r.puladas.length) partes.push(`Não deu para repetir: ${r.puladas.map((p) => `${p.nome} (${p.motivo})`).join("; ")}.`);
  if (r.criadas > 0) partes.push(form.get("agendar") === "1" ? "Confira abaixo, edite o que precisar e agende." : "Confira abaixo e emita quando estiver tudo certo.");
  return r.criadas > 0 ? { ok: true, mensagem: partes.join(" ") } : { erro: partes.join(" ") };
}

const rapidoSchema = z
  .object({
    id: z.uuid(),
    empresa_id: z.uuid(),
    tomador_id: z.uuid({ message: "escolha o tomador" }),
    servico_id: z.string().optional(),
    descricao: txt(2000).min(1, "informe a descrição"),
    valor: txt(30).refine((v) => {
      try {
        return lerValor(v).greaterThan(0);
      } catch {
        return false;
      }
    }, "valor inválido"),
    competencia: txt(7).regex(/^\d{4}-\d{2}$/, "competência AAAA-MM"),
    iss_retido: z.string().optional().transform((v) => v === "on" || v === "true"),
    aliquota_iss: opc(10),
    ret_inss: pctOpc,
    ret_irrf: pctOpc,
    ret_csll: pctOpc,
    ret_pis: pctOpc,
    ret_cofins: pctOpc,
    desconto_incondicionado: descontoOpc,
    desconto_condicionado: descontoOpc,
    acao: z.enum(["salvar", "emitir"]).default("salvar"),
    confirmar_duplicidade: z.string().optional().transform((v) => v === "sim"),
  })
  .refine((d) => !d.iss_retido || !!d.aliquota_iss, { message: "ISS retido exige alíquota", path: ["aliquota_iss"] });

/** Edição rápida de um rascunho (janela da tela Repetir): tomador, serviço, competência, valor, descrição, ISS e retenções. */
export async function salvarRascunhoRapido(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = rapidoSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  exigir(podeEmitir(perfil, d.empresa_id));
  const db = await supabaseServidor();
  const { data: atual } = await db.from("nota").select("situacao, servico_id, codigo_tributacao_nacional, codigo_nbs").eq("empresa_id", d.empresa_id).eq("id", d.id).maybeSingle();
  if (!atual) return { erro: "Rascunho não encontrado." };
  if (atual.situacao !== "rascunho" && atual.situacao !== "rejeitada") return { erro: "Esta nota já foi enviada e não pode mais ser editada." };
  const { data: emp } = await db.from("empresa").select("regime_iss, regime").eq("id", d.empresa_id).single();
  if (emp?.regime_iss === "sociedade_profissionais" && d.iss_retido) return { erro: "Esta empresa tem ISS fixo (sociedade de profissionais): o tomador não retém ISS. Desmarque o ISS retido." };
  const { data: tom } = await db.from("tomador").select("id").eq("empresa_id", d.empresa_id).eq("id", d.tomador_id).maybeSingle();
  if (!tom) return { erro: "Tomador não encontrado nos cadastros desta empresa." };

  const valor = dinheiro(d.valor);
  const pct: PercentuaisRetencao = {};
  for (const t of TRIBUTOS_RETIDOS) pct[t] = d[`ret_${t}`];
  const aliquota = d.iss_retido ? lerValor(d.aliquota_iss!).toFixed(2) : null;
  let fiscais;
  try {
    fiscais = camposFiscaisNota({ valorServico: valor, issRetido: d.iss_retido, aliquotaIss: aliquota, pct, descontos: { incondicionado: d.desconto_incondicionado, condicionado: d.desconto_condicionado } });
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
  const campos: Record<string, unknown> = {
    tomador_id: d.tomador_id,
    descricao: d.descricao,
    valor_servico: valor,
    competencia: `${d.competencia}-01`,
    iss_retido: d.iss_retido,
    aliquota_iss: aliquota,
    ...fiscais,
    situacao: "rascunho",
  };
  // trocar o serviço traz o código de tributação, o NBS e o município do cadastro; a descrição fica a digitada
  if (d.servico_id && d.servico_id !== "manter") {
    const { data: sv } = await db.from("servico").select("id, codigo_tributacao_nacional, codigo_nbs, cod_municipio_prestacao").eq("empresa_id", d.empresa_id).eq("id", d.servico_id).maybeSingle();
    if (!sv) return { erro: "Serviço não encontrado nos cadastros desta empresa." };
    campos.servico_id = sv.id;
    campos.codigo_tributacao_nacional = sv.codigo_tributacao_nacional;
    campos.codigo_nbs = sv.codigo_nbs;
    if (sv.cod_municipio_prestacao) campos.cod_municipio_prestacao = sv.cod_municipio_prestacao;
  }
  const codigo = String(campos.codigo_tributacao_nacional ?? atual.codigo_tributacao_nacional ?? "");
  if (exigeObra(codigo)) {
    const ob = obraDoFormulario(form);
    if ("erro" in ob) return { erro: ob.erro };
    if (!ob.obra && d.acao === "emitir") return { erro: FALTA_OBRA };
    campos.obra = ob.obra;
  }
  const ibs = levaIbsCbs(emp?.regime) ? ibsCbsDoFormulario(form) : null;
  if (ibs) {
    if (ibs.guardarEm) await guardarIbsCbsNoServico(db, d.empresa_id, ibs.guardarEm, codigo, ibs);
    Object.assign(campos, await colunasIbsCbs(db, { ...atual, ...campos, empresa_id: d.empresa_id }, emp?.regime, ibs));
  }
  const { error } = await db.from("nota").update(campos).eq("empresa_id", d.empresa_id).eq("id", d.id).in("situacao", ["rascunho", "rejeitada"]);
  if (error) return { erro: error.message };
  if (d.acao === "emitir") {
    const r2 = await enfileirar(db, perfil, d.empresa_id, d.id, d.confirmar_duplicidade);
    if (r2) return r2;
  }
  revalidatePath("/notas");
  revalidatePath("/notas/repetir");
  return { ok: true, mensagem: d.acao === "emitir" ? "Nota enviada para a fila de emissão." : "Rascunho salvo." };
}

/**
 * Emitir em lote os rascunhos marcados (tela Repetir). Cada um passa pela mesma conferência da emissão
 * normal; o que for parecido com nota já existente no mês fica como rascunho para a pessoa decidir.
 * A numeração da DPS é dada pela fila, uma nota de cada vez.
 */
export async function emitirRascunhosEmLote(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeEmitir(perfil, empresaId));
  const ids = [...new Set(form.getAll("nota").map(String))].filter((v) => z.uuid().safeParse(v).success);
  if (ids.length === 0) return { erro: "Marque pelo menos um rascunho para emitir." };
  if (form.get("confirmado") !== "sim") return { erro: "Confirme a emissão." };
  const db = await supabaseServidor();
  let enviadas = 0;
  const paradas: string[] = [];
  for (const id of ids) {
    const r = await enfileirar(db, perfil, empresaId, id, false, false);
    if (r) {
      const { data: n } = await db.from("nota").select("tomador:tomador(nome)").eq("empresa_id", empresaId).eq("id", id).maybeSingle();
      const nome = (n?.tomador as unknown as { nome: string } | null)?.nome ?? "nota";
      paradas.push(`${nome}: ${r.confirmar ? "parecida com outra nota do mês (abra em Editar e emita de lá se for isso mesmo)" : r.erro}`);
    } else enviadas++;
  }
  if (enviadas > 0) await dispararFila();
  revalidatePath("/notas");
  revalidatePath("/notas/repetir");
  revalidatePath("/notas/planilha");
  const msg = `${enviadas === 1 ? "1 nota foi" : `${enviadas} notas foram`} para a fila de emissão.${paradas.length ? ` Ficaram como rascunho: ${paradas.join("; ")}.` : ""}`;
  return enviadas > 0 ? { ok: true, mensagem: msg } : { erro: msg };
}

/** Passo 2 da tela Repetir: o botão "Agendar as marcadas" agenda; o de emitir manda para a fila. */
export async function emitirOuAgendarLote(e: Estado, form: FormData): Promise<Estado> {
  if (form.get("acao") === "agendar") {
    const { agendarRascunhos } = await import("../agendadas/actions");
    return agendarRascunhos(e, form);
  }
  return emitirRascunhosEmLote(e, form);
}

/** Apagar um rascunho na tela Repetir (só rascunho; nota enviada não se apaga). */
export async function apagarRascunhoRepetido(form: FormData): Promise<void> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeEmitir(perfil, empresaId));
  const id = z.uuid().safeParse(form.get("id"));
  if (id.success) {
    const db = await supabaseServidor();
    const { error } = await db.from("nota").delete().eq("empresa_id", empresaId).eq("id", id.data).eq("situacao", "rascunho");
    if (error) console.error(JSON.stringify({ acao: "apagar_rascunho", nota: id.data, erro: error.message }));
  }
  revalidatePath("/notas");
  revalidatePath("/notas/repetir");
  revalidatePath("/notas/planilha");
  const para = String(form.get("para") ?? "");
  const q = new URLSearchParams();
  if (/^\d{4}-\d{2}$/.test(para)) q.set("para", para);
  if (form.get("agendar") === "1") q.set("agendar", "1");
  // a tela Importar planilha de clientes usa o mesmo apagar e volta para ela
  const tela = form.get("volta") === "planilha" ? "/notas/planilha" : "/notas/repetir";
  redirect(`${tela}${q.size ? `?${q}` : ""}`);
}

/** XML de nota anterior para servir de modelo (AT-019, AT-031). */
export async function importarXmlModelo(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = String(form.get("empresa_id"));
  exigir(podeEmitir(perfil, empresaId));
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0 || arquivo.size > 1024 * 1024) return { erro: "Escolha um XML de NFS-e (até 1 MB)." };
  const buf = Buffer.from(await arquivo.arrayBuffer());
  const { lerNfse } = await import("@/lib/nfse/nfse-parser");
  let modelo;
  try {
    modelo = lerNfse(buf.toString("utf8"));
  } catch (e) {
    return { erro: `Não é uma NFS-e do padrão nacional: ${e instanceof Error ? e.message : e}` };
  }
  const admin = supabaseAdmin();
  const hash = sha256(buf);
  const caminho = `${empresaId}/xml/${hash}.xml`;
  const up = await admin.storage.from("documentos").upload(caminho, buf, { contentType: "application/xml", upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) return { erro: `Storage: ${up.error.message}` };
  const { data: emp } = await admin.from("empresa").select("cnpj").eq("id", empresaId).single();
  const { inserirComResumo, resumoDaNfse } = await import("@/lib/nfse/resumo-documento");
  const doc = await inserirComResumo(
    (l) => admin.from("documento").insert(l).select("id").single(),
    { empresa_id: empresaId, tipo: "xml_origem", storage_path: caminho, sha256: hash, tamanho: buf.length, content_type: "application/xml", nome_original: arquivo.name, criado_por: perfil.usuarioId },
    emp ? resumoDaNfse(modelo, String(emp.cnpj)) : null,
  );
  if (doc.error?.code === "23505") return { erro: "Este XML já foi importado. Nada novo foi importado." };
  if (doc.error || !doc.data) return { erro: doc.error?.message ?? "não gravou o XML" };
  // nota emitida pela empresa: tomador e serviço vão para os cadastros (sem sobrescrever o que já existe)
  if (emp) await aprenderDaNfse(await supabaseServidor(), { id: empresaId, cnpj: String(emp.cnpj) }, modelo, "xml").catch((e) => console.error(JSON.stringify({ acao: "cadastro_xml", erro: e instanceof Error ? e.message : String(e) })));
  redirect(`/notas/nova?empresa=${empresaId}&documento=${doc.data.id}`);
}

/** Resultado de uma rodada da busca no ADN, para a tela mostrar o andamento. */
export type RodadaAdnTela = {
  ok?: boolean;
  erro?: string;
  /** Outra busca (a automática das 6h ou de outra pessoa) está rodando agora: a tela espera e tenta de novo. */
  ocupado?: boolean;
  novos?: number;
  repetidos?: number;
  tomadores?: number;
  servicos?: number;
  /** AAAA-MM-01 da nota mais recente que passou nesta rodada. */
  competencia?: string | null;
  /** true = chegou ao fim da fila do ADN. */
  fim?: boolean;
  /** cancelamentos/substituições guardados nesta rodada */
  eventos?: number;
  /** o que a rodada ainda estava fazendo depois das notas novas: "cancelamentos" ou "impostos" */
  etapa?: string | null;
};

/**
 * Uma rodada (até ~45 s) da busca no ADN para a empresa. A tela chama de novo enquanto fim=false e soma
 * os números; o progresso fica salvo no cursor a cada página, então fechar a tela não perde nada.
 */
export async function rodadaBuscaAdn(empresaId: string): Promise<RodadaAdnTela> {
  const perfil = await perfilAtual();
  exigir(podeBuscarEBaixar(perfil, empresaId));
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  let j: { ocupado?: boolean; empresas?: { novos?: number; repetidos?: number; cadastros?: { tomadores?: number; servicos?: number }; competencia?: string | null; fim?: boolean; erro?: string; eventos?: number; etapa?: string | null }[] };
  try {
    const r = await fetch(`${base}/api/worker/adn?empresa=${encodeURIComponent(empresaId)}&segundos=45`, { method: "POST", headers: { "x-worker-secret": config().WORKER_SECRET }, cache: "no-store" });
    j = await r.json();
  } catch (e) {
    return { erro: `Não foi possível falar com o ADN agora (${e instanceof Error ? e.message : String(e)}). O que já veio está guardado; tente de novo em instantes.` };
  }
  if (j.ocupado) return { ocupado: true };
  const e = j.empresas?.[0];
  if (!e) return { erro: "A busca não retornou resultado." };
  if (e.erro) return { erro: `Falha na busca: ${e.erro}` };
  return { ok: true, novos: e.novos ?? 0, repetidos: e.repetidos ?? 0, tomadores: e.cadastros?.tomadores ?? 0, servicos: e.cadastros?.servicos ?? 0, competencia: e.competencia ?? null, fim: e.fim !== false, eventos: e.eventos ?? 0, etapa: e.etapa ?? null };
}
