"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigir, podeEmitir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { PlanilhaInvalida, type ErroLinha } from "@/lib/importacao/planilha";
import { lerPlanilhaClientes, type LinhaCliente } from "@/lib/importacao/planilha-clientes";
import { lerValor } from "@/lib/money";
import { camposFiscaisNota, percentuaisDaLinha } from "@/lib/nfse/retencoes";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";

/**
 * Importar notas por planilha de clientes (pedido do José, 06/12/2026). Passo 1: ler a planilha e mostrar
 * quem já é cliente e quem é novo, sem gravar nada. Passo 2: com o serviço escolhido na tela (um para todas
 * ou um por linha), cadastrar os clientes novos e criar os rascunhos do mês. Nada vai para a Receita aqui:
 * a emissão em lote é feita depois, na mesma tela, com confirmação.
 */

export type LinhaConferida = LinhaCliente & {
  /** cliente já cadastrado nesta empresa (pelo CPF/CNPJ) */
  cadastrado: boolean;
  nomeCadastrado: string | null;
  /** já existe nota deste cliente, com este valor, na competência escolhida */
  jaTemNota: boolean;
};
export type Conferencia = { erro?: string; erros?: ErroLinha[]; linhas?: LinhaConferida[]; repetidos?: string[] };
export type ResultadoImportacao = { ok?: boolean; erro?: string; erros?: ErroLinha[]; mensagem?: string; competencia?: string };

const MAX_BYTES = 3 * 1024 * 1024;
type Db = Awaited<ReturnType<typeof supabaseServidor>>;

async function lerArquivo(form: FormData): Promise<{ linhas: LinhaCliente[]; erros: ErroLinha[] } | { erro: string }> {
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Escolha a planilha." };
  if (arquivo.size > MAX_BYTES) return { erro: "Planilha maior que 3 MB." };
  try {
    return await lerPlanilhaClientes(Buffer.from(await arquivo.arrayBuffer()), arquivo.name);
  } catch (e) {
    if (e instanceof PlanilhaInvalida) return { erro: e.message };
    throw e;
  }
}

const competenciaDe = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "");
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? `${s}-01` : null;
};

type TomadorCad = { id: string; tipo_documento: string; documento: string; nome: string; email: string | null };

async function tomadoresDe(db: Db, empresaId: string, docs: string[]): Promise<Map<string, TomadorCad>> {
  const mapa = new Map<string, TomadorCad>();
  const unicos = [...new Set(docs)];
  for (let i = 0; i < unicos.length; i += 200) {
    const { data, error } = await db.from("tomador").select("id, tipo_documento, documento, nome, email").eq("empresa_id", empresaId).in("documento", unicos.slice(i, i + 200));
    if (error) throw new Error(`tomadores: ${error.message}`);
    for (const t of (data ?? []) as TomadorCad[]) mapa.set(`${t.tipo_documento}:${t.documento}`, { ...t, id: String(t.id) });
  }
  return mapa;
}

/** Notas que já existem no mês (fora canceladas/substituídas), por tomador + valor: para não importar duas vezes. */
async function notasDoMes(db: Db, empresaId: string, competencia: string): Promise<Set<string>> {
  const { data, error } = await db
    .from("nota")
    .select("tomador_id, valor_servico")
    .eq("empresa_id", empresaId)
    .eq("competencia", competencia)
    .not("situacao", "in", "(cancelada,substituida)")
    .limit(20000);
  if (error) throw new Error(`notas do mês: ${error.message}`);
  return new Set((data ?? []).map((n) => `${n.tomador_id}:${lerValor(String(n.valor_servico)).toFixed(2)}`));
}

/** Passo 1: ler e conferir a planilha. Não grava nada. */
export async function conferirPlanilhaClientes(form: FormData): Promise<Conferencia> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeEmitir(perfil, empresaId));
  const lida = await lerArquivo(form);
  if ("erro" in lida) return { erro: lida.erro };
  const db = await supabaseServidor();
  const cad = await tomadoresDe(db, empresaId, lida.linhas.map((l) => l.documento));
  const competencia = competenciaDe(form.get("competencia"));
  const doMes = competencia ? await notasDoMes(db, empresaId, competencia) : new Set<string>();
  const vistos = new Map<string, number>();
  for (const l of lida.linhas) vistos.set(l.documento, (vistos.get(l.documento) ?? 0) + 1);
  const linhas: LinhaConferida[] = lida.linhas.map((l) => {
    const t = cad.get(`${l.tipoDocumento}:${l.documento}`);
    return { ...l, cadastrado: Boolean(t), nomeCadastrado: t?.nome ?? null, jaTemNota: Boolean(t && l.valor && doMes.has(`${t.id}:${l.valor}`)) };
  });
  const repetidos = lida.linhas.filter((l) => (vistos.get(l.documento) ?? 0) > 1).map((l) => `linha ${l.linha} (${l.nome})`);
  return { linhas, erros: lida.erros, repetidos };
}

type ServicoCad = {
  id: string;
  descricao: string;
  codigo_tributacao_nacional: string;
  codigo_nbs: string | null;
  cod_municipio_prestacao: string | null;
  valor_padrao: string | number | null;
  iss_retido: boolean;
  aliquota_iss: string | number | null;
} & Record<string, unknown>;

/** Passo 2: cadastrar os clientes novos e criar os rascunhos com o serviço escolhido. */
export async function importarPlanilhaClientes(form: FormData): Promise<ResultadoImportacao> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeEmitir(perfil, empresaId));
  const competencia = competenciaDe(form.get("competencia"));
  if (!competencia) return { erro: "Escolha a competência (mês do serviço)." };
  const lida = await lerArquivo(form);
  if ("erro" in lida) return { erro: lida.erro };

  const incluir = new Set(form.getAll("incluir").map((v) => Number(v)));
  const escolhidas = lida.linhas.filter((l) => incluir.has(l.linha));
  if (escolhidas.length === 0) return { erro: "Marque pelo menos um cliente para importar." };

  const db = await supabaseServidor();
  const [{ data: emp }, { data: servicos }] = await Promise.all([
    db.from("empresa").select("cod_municipio, regime_iss").eq("id", empresaId).single(),
    db.from("servico").select("*").eq("empresa_id", empresaId).eq("ativo", true).limit(1000),
  ]);
  const porId = new Map(((servicos ?? []) as ServicoCad[]).map((s) => [String(s.id), s]));
  const geral = String(form.get("servico_geral") ?? "");
  const descricaoGeral = String(form.get("descricao_geral") ?? "").trim().slice(0, 2000);
  const issFixo = emp?.regime_iss === "sociedade_profissionais";

  const erros: ErroLinha[] = [];
  const prontas: { l: LinhaCliente; s: ServicoCad; valor: string; descricao: string }[] = [];
  for (const l of escolhidas) {
    const sid = String(form.get(`servico_${l.linha}`) || geral);
    const s = porId.get(sid);
    if (!s) { erros.push({ linha: l.linha, campo: "Serviço", mensagem: "escolha o serviço" }); continue; }
    if (issFixo && s.iss_retido) { erros.push({ linha: l.linha, campo: "Serviço", mensagem: "a empresa tem ISS fixo e este serviço está com ISS retido; ajuste o serviço em Serviços" }); continue; }
    const valor = l.valor ?? (s.valor_padrao != null ? lerValor(String(s.valor_padrao)).toFixed(2) : null);
    if (!valor) { erros.push({ linha: l.linha, campo: "Valor", mensagem: "a planilha não tem valor e o serviço não tem valor padrão" }); continue; }
    const descricao = l.descricao ?? (descricaoGeral || s.descricao);
    if (!s.cod_municipio_prestacao && !emp?.cod_municipio) { erros.push({ linha: l.linha, campo: "Serviço", mensagem: "sem município da prestação" }); continue; }
    prontas.push({ l, s, valor, descricao });
  }
  if (erros.length > 0) return { erro: "Nada foi importado. Corrija o que está abaixo e clique em Importar de novo.", erros };

  const admin = supabaseAdmin();
  const cad = await tomadoresDe(db, empresaId, prontas.map((p) => p.l.documento));
  const doMes = await notasDoMes(db, empresaId, competencia);

  const imp = await admin.from("importacao").insert({ empresa_id: empresaId, tipo: "planilha", competencia, linhas: prontas.length, criado_por: perfil.usuarioId }).select("id").single();
  if (imp.error) return { erro: `Não gravou a importação: ${imp.error.message}` };

  let novos = 0;
  let criadas = 0;
  const puladas: string[] = [];
  const notas: Record<string, unknown>[] = [];
  for (const { l, s, valor, descricao } of prontas) {
    const k = `${l.tipoDocumento}:${l.documento}`;
    let t = cad.get(k);
    if (!t) {
      const novo = await db
        .from("tomador")
        .insert({ empresa_id: empresaId, tipo_documento: l.tipoDocumento, documento: l.documento, nome: l.nome, email: l.email, origem: "planilha" })
        .select("id, tipo_documento, documento, nome, email")
        .single();
      if (novo.error) { puladas.push(`${l.nome}: não cadastrou o cliente (${novo.error.message})`); continue; }
      t = { ...(novo.data as TomadorCad), id: String(novo.data.id) };
      cad.set(k, t);
      novos++;
    } else if (!t.email && l.email) {
      // cliente já cadastrado sem e-mail: guarda o e-mail da planilha (o resto do cadastro não muda)
      await db.from("tomador").update({ email: l.email }).eq("empresa_id", empresaId).eq("id", t.id);
      t.email = l.email;
    }
    const chave = `${t.id}:${valor}`;
    if (doMes.has(chave)) { puladas.push(`${l.nome}: já tem nota de ${valor.replace(".", ",")} neste mês`); continue; }
    doMes.add(chave);
    const pct = percentuaisDaLinha(s);
    const aliquota = s.iss_retido && s.aliquota_iss != null ? lerValor(String(s.aliquota_iss)).toFixed(2) : null;
    let fiscais;
    try {
      fiscais = camposFiscaisNota({ valorServico: valor, issRetido: Boolean(aliquota), aliquotaIss: aliquota, pct });
    } catch (e) {
      puladas.push(`${l.nome}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    notas.push({
      empresa_id: empresaId,
      situacao: "rascunho",
      origem: "planilha",
      competencia,
      tomador_id: t.id,
      servico_id: s.id,
      codigo_tributacao_nacional: s.codigo_tributacao_nacional,
      codigo_nbs: s.codigo_nbs,
      descricao,
      cod_municipio_prestacao: s.cod_municipio_prestacao ?? emp?.cod_municipio,
      valor_servico: valor,
      iss_retido: Boolean(aliquota),
      aliquota_iss: aliquota,
      ...fiscais,
      importacao_id: imp.data.id,
      criado_por: perfil.usuarioId,
    });
  }
  for (let i = 0; i < notas.length; i += 200) {
    const { error } = await admin.from("nota").insert(notas.slice(i, i + 200));
    if (error) {
      await admin.from("importacao").update({ notas_criadas: criadas }).eq("empresa_id", empresaId).eq("id", imp.data.id);
      return { erro: `Não criou os rascunhos: ${error.message}. ${criadas} já tinham sido criados.` };
    }
    criadas += Math.min(200, notas.length - i);
  }
  await admin.from("importacao").update({ notas_criadas: criadas }).eq("empresa_id", empresaId).eq("id", imp.data.id);
  revalidatePath("/notas");
  revalidatePath("/notas/planilha");
  revalidatePath("/tomadores");

  const partes = [criadas === 1 ? "1 rascunho criado." : `${criadas} rascunhos criados.`];
  if (novos) partes.push(novos === 1 ? "1 cliente novo cadastrado." : `${novos} clientes novos cadastrados.`);
  if (puladas.length) partes.push(`Ficaram de fora: ${puladas.join("; ")}.`);
  if (criadas) partes.push("Confira embaixo e emita.");
  return criadas > 0 ? { ok: true, mensagem: partes.join(" "), competencia: competencia.slice(0, 7) } : { erro: partes.join(" ") };
}
