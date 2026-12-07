import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { casarBoleto, type Candidato } from "./casar";
import { BoletoIlegivel, lerBoleto, type BoletoLido } from "./ler-boleto";

export const BOLETO_TAMANHO_MAX = 2.5 * 1024 * 1024;

export type Destino = { tipo: "recorrencia" | "nota"; id: string };

export type BoletoLinha = {
  id: string;
  empresa_id: string;
  storage_path: string;
  sha256: string;
  nome_original: string | null;
  valor: string | null;
  vencimento: string | null;
  pagador_documento: string | null;
  competencia: string;
  recorrencia_id: string | null;
  nota_id: string | null;
  situacao: "ligado" | "conferir" | "descartado";
  motivo: string | null;
  criado_em: string;
};

export const COLUNAS_BOLETO = "id, empresa_id, storage_path, sha256, nome_original, valor, vencimento, pagador_documento, competencia, recorrencia_id, nota_id, situacao, motivo, criado_em";

async function textoDoPdf(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);
  return (await extractText(pdf, { mergePages: true })).text;
}

/** Lê o PDF; o que não der para ler fica com o motivo (o boleto entra mesmo assim, para ligar à mão). */
async function lerPdf(bytes: Buffer, cnpjEmpresa: string): Promise<{ lido: BoletoLido | null; motivo: string | null }> {
  try {
    return { lido: lerBoleto(await textoDoPdf(new Uint8Array(bytes)), cnpjEmpresa), motivo: null };
  } catch (e) {
    return { lido: null, motivo: e instanceof BoletoIlegivel ? e.message : "não consegui ler o PDF" };
  }
}

/** Notas agendadas ativas na competência e notas avulsas (não canceladas) da competência, com o CPF/CNPJ do tomador. */
export async function candidatosDaCompetencia(db: SupabaseClient, empresaId: string, competencia: string): Promise<Candidato[]> {
  const [{ data: recs }, { data: notas }] = await Promise.all([
    db.from("nota_recorrente").select("id, valor_servico, inicio, fim, tomador:tomador(nome, documento)").eq("empresa_id", empresaId).lte("inicio", competencia),
    db.from("nota").select("id, valor_servico, recorrencia_id, tomador:tomador(nome, documento)").eq("empresa_id", empresaId).eq("competencia", competencia).is("recorrencia_id", null)
      .not("situacao", "in", "(cancelada,substituida)").not("tomador_id", "is", null),
  ]);
  type Tom = { nome: string; documento: string } | null;
  const lista: Candidato[] = [];
  for (const r of recs ?? []) {
    if (r.fim && String(r.fim) < competencia) continue;
    const t = r.tomador as unknown as Tom;
    if (t) lista.push({ tipo: "recorrencia", id: String(r.id), documento: t.documento, valor: String(r.valor_servico), nome: t.nome });
  }
  for (const n of notas ?? []) {
    const t = n.tomador as unknown as Tom;
    if (t) lista.push({ tipo: "nota", id: String(n.id), documento: t.documento, valor: String(n.valor_servico), nome: t.nome });
  }
  return lista;
}

export type Recebido = { id: string; situacao: "ligado" | "conferir"; nome: string; motivo: string | null; para: string | null; repetido?: boolean };

/**
 * Guarda o PDF do boleto (Storage + tabela boleto, 0038). Com destino (botão "Anexar boleto"), liga direto;
 * sem destino (vários de uma vez), cruza pelo CPF/CNPJ do pagador e pelo valor na competência escolhida.
 * O mesmo PDF enviado de novo não duplica: devolve o que já está guardado (ou religa, se tinha sido descartado).
 */
export async function receberBoleto(
  admin: SupabaseClient,
  p: { empresaId: string; cnpjEmpresa: string; bytes: Buffer; nome: string; competencia: string; destino: Destino | null; criadoPor: string },
): Promise<Recebido | { erro: string }> {
  if (p.bytes.length === 0) return { erro: `${p.nome}: arquivo vazio.` };
  if (p.bytes.length > BOLETO_TAMANHO_MAX) return { erro: `${p.nome}: o PDF passa de 2,5 MB.` };
  if (p.bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return { erro: `${p.nome}: não é um PDF.` };
  const sha256 = createHash("sha256").update(p.bytes).digest("hex");
  const { lido, motivo: motivoLeitura } = await lerPdf(p.bytes, p.cnpjEmpresa);

  let ligar: Destino | null = p.destino;
  let motivo: string | null = null;
  let para: string | null = null;
  if (!ligar) {
    if (!lido) motivo = motivoLeitura;
    else {
      const r = casarBoleto(lido, await candidatosDaCompetencia(admin, p.empresaId, p.competencia));
      if ("ligar" in r) {
        ligar = { tipo: r.ligar.tipo, id: r.ligar.id };
        para = r.ligar.nome;
      } else motivo = r.motivo;
    }
  }
  const campos = {
    nome_original: p.nome.slice(0, 200),
    linha_digitavel: lido?.linhaDigitavel ?? null,
    valor: lido?.valor ?? null,
    vencimento: lido?.vencimento ?? null,
    pagador_documento: lido?.pagador ?? null,
    competencia: p.competencia,
    recorrencia_id: ligar?.tipo === "recorrencia" ? ligar.id : null,
    nota_id: ligar?.tipo === "nota" ? ligar.id : null,
    situacao: ligar ? ("ligado" as const) : ("conferir" as const),
    motivo,
  };

  const { data: ja } = await admin.from("boleto").select("id, situacao, nome_original").eq("empresa_id", p.empresaId).eq("sha256", sha256).maybeSingle();
  if (ja) {
    // já guardado: só religa se estava descartado ou se agora veio com destino (anexar à mão)
    if (ja.situacao === "descartado" || p.destino) {
      const { error } = await admin.from("boleto").update(campos).eq("empresa_id", p.empresaId).eq("id", ja.id);
      if (error) return { erro: `${p.nome}: ${error.message}` };
      if (ligar?.tipo === "recorrencia") await admin.from("nota_recorrente").update({ esperar_boleto: true }).eq("empresa_id", p.empresaId).eq("id", ligar.id);
      return { id: String(ja.id), situacao: campos.situacao, nome: p.nome, motivo, para };
    }
    return { id: String(ja.id), situacao: ja.situacao as "ligado" | "conferir", nome: p.nome, motivo: "este PDF já tinha sido enviado", para: null, repetido: true };
  }

  const caminho = `${p.empresaId}/boletos/${sha256}.pdf`;
  const up = await admin.storage.from("documentos").upload(caminho, p.bytes, { contentType: "application/pdf", upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) return { erro: `${p.nome}: não foi possível guardar o PDF (${up.error.message}).` };
  const { data, error } = await admin
    .from("boleto")
    .insert({ ...campos, empresa_id: p.empresaId, storage_path: caminho, sha256, tamanho: p.bytes.length, criado_por: p.criadoPor })
    .select("id")
    .single();
  if (error) return { erro: `${p.nome}: ${error.message}` };
  // agendamento com boleto: dali em diante o e-mail espera o boleto do mês (até 3 dias)
  if (ligar?.tipo === "recorrencia") await admin.from("nota_recorrente").update({ esperar_boleto: true }).eq("empresa_id", p.empresaId).eq("id", ligar.id);
  return { id: String(data.id), situacao: campos.situacao, nome: p.nome, motivo, para };
}

/** Boletos ligados à nota: os anexados a ela e os do agendamento dela na mesma competência. */
export async function boletosDaNota(db: SupabaseClient, n: { id: string; empresa_id: string; recorrencia_id?: string | null; competencia?: string | null }): Promise<BoletoLinha[]> {
  const filtro = n.recorrencia_id && n.competencia
    ? `nota_id.eq.${n.id},and(recorrencia_id.eq.${n.recorrencia_id},competencia.eq.${n.competencia})`
    : `nota_id.eq.${n.id}`;
  const { data, error } = await db.from("boleto").select(COLUNAS_BOLETO).eq("empresa_id", n.empresa_id).eq("situacao", "ligado").or(filtro).order("criado_em");
  if (error) {
    // banco ainda sem o 0038: segue sem boleto
    if (error.code !== "42P01" && error.code !== "PGRST205") console.error("boletosDaNota", n.id, error);
    return [];
  }
  return (data ?? []) as BoletoLinha[];
}

/** Baixa o PDF do boleto conferindo o SHA-256 gravado: arquivo alterado não sai. */
export async function baixarBoleto(admin: SupabaseClient, b: Pick<BoletoLinha, "storage_path" | "sha256">): Promise<Buffer> {
  const arq = await admin.storage.from("documentos").download(b.storage_path);
  if (arq.error || !arq.data) throw new Error("boleto indisponível");
  const buf = Buffer.from(await arq.data.arrayBuffer());
  if (createHash("sha256").update(buf).digest("hex") !== String(b.sha256).trim()) throw new Error("o PDF do boleto não confere com o original");
  return buf;
}

/** Nome do anexo: Boleto-venc-AAAA-MM-DD.pdf (ou o número de ordem). */
export function nomeDoBoleto(b: Pick<BoletoLinha, "vencimento">, i: number, total: number): string {
  const sufixo = total > 1 ? `-${i + 1}` : "";
  return b.vencimento ? `Boleto-vencimento-${b.vencimento.split("-").reverse().join("-")}${sufixo}.pdf` : `Boleto${sufixo}.pdf`;
}
