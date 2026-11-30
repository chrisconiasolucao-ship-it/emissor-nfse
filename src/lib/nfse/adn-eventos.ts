import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sha256 } from "@/lib/importacao/planilha";
import type { DocumentoAdn, PaginaAdn } from "./adn-client";
import { lerEventoNfse, lerValoresNfse } from "./nfse-valores";

/**
 * Eventos do ADN (cancelamento, substituição...) e valores das NFS-e (ISS, retenções) para os relatórios.
 * Erros de banco aqui não derrubam a busca de notas: quem chama decide (as funções devolvem/lançam).
 */

/** Documentos tratados ao mesmo tempo (download/gravação). O banco e o Storage aguentam bem esse número. */
export const PARALELO_ADN = 8;

/** Roda fn em grupos de até n itens ao mesmo tempo, na ordem; para antes de um grupo se o prazo passou. */
async function emGrupos<T, R>(itens: T[], n: number, fn: (x: T) => Promise<R>, prazo?: number): Promise<{ feitos: R[]; parou: boolean }> {
  const feitos: R[] = [];
  for (let i = 0; i < itens.length; i += n) {
    if (prazo != null && Date.now() >= prazo) return { feitos, parou: true };
    feitos.push(...(await Promise.all(itens.slice(i, i + n).map(fn))));
  }
  return { feitos, parou: false };
}

/** Guarda um evento distribuído pelo ADN. Devolve o efeito, ou null quando o XML não é um evento de NFS-e. */
export async function guardarEventoAdn(db: SupabaseClient, empresaId: string, d: DocumentoAdn): Promise<"cancelada" | "substituida" | "nenhum" | null> {
  const ev = lerEventoNfse(d.xml);
  if (!ev) return null;
  // o XML do evento fica guardado como documento (só acréscimo; repetido não duplica)
  let documentoId: string | null = null;
  try {
    const xml = Buffer.from(d.xml, "utf8");
    const hash = sha256(xml);
    const caminho = `${empresaId}/adn/eventos/${hash}.xml`;
    const up = await db.storage.from("documentos").upload(caminho, xml, { contentType: "application/xml", upsert: false });
    if (!up.error || /exists|duplicate/i.test(up.error.message)) {
      const ins = await db.from("documento").insert({ empresa_id: empresaId, tipo: "xml_evento", storage_path: caminho, sha256: hash, tamanho: xml.length, content_type: "application/xml", nome_original: `${ev.chave_nfse}-${ev.codigo}.xml` }).select("id").maybeSingle();
      if (ins.data?.id) documentoId = ins.data.id as string;
      else {
        const ja = await db.from("documento").select("id").eq("empresa_id", empresaId).eq("tipo", "xml_evento").eq("sha256", hash).maybeSingle();
        documentoId = (ja.data?.id as string | undefined) ?? null;
      }
    }
  } catch {
    /* sem o arquivo, o evento ainda vale */
  }
  const r = await db.from("nfse_evento_adn").upsert(
    { empresa_id: empresaId, chave_nfse: ev.chave_nfse, codigo: ev.codigo, efeito: ev.efeito, chave_substituta: ev.chave_substituta, ocorrido_em: ev.ocorrido_em, nsu: d.nsu.toString(), documento_id: documentoId },
    { onConflict: "empresa_id,chave_nfse,codigo", ignoreDuplicates: true },
  );
  if (r.error) throw new Error(`evento: ${r.error.message}`);
  return ev.efeito;
}

/** Lê e grava os valores (ISS, retenções) de um XML de NFS-e já guardado como documento. */
export async function guardarValoresNfse(db: SupabaseClient, empresaId: string, documentoId: string, xml: string): Promise<boolean> {
  let linha: Record<string, unknown>;
  try {
    linha = { documento_id: documentoId, empresa_id: empresaId, ...lerValoresNfse(xml), erro: null };
  } catch (e) {
    linha = { documento_id: documentoId, empresa_id: empresaId, erro: e instanceof Error ? e.message.slice(0, 300) : "XML inválido" };
  }
  const r = await db.from("nfse_valores").upsert(linha, { onConflict: "documento_id" });
  if (r.error) throw new Error(`valores: ${r.error.message}`);
  return linha.erro == null;
}

/** Lê os valores dos XMLs que ainda não foram lidos (notas importadas antes desta versão), até o prazo. */
export async function lerValoresPendentes(db: SupabaseClient, empresaId: string, ate: number): Promise<{ lidos: number; faltam: boolean }> {
  let lidos = 0;
  while (Date.now() < ate) {
    const { data, error } = await db.rpc("fn_documentos_sem_valores", { p_empresa: empresaId, p_limite: 100 });
    if (error) throw new Error(`valores pendentes: ${error.message}`);
    const docs = (data ?? []) as { id: string; storage_path: string }[];
    if (!docs.length) return { lidos, faltam: false };
    const g = await emGrupos(docs, PARALELO_ADN, async (d) => {
      const arq = await db.storage.from("documentos").download(d.storage_path);
      if (arq.error || !arq.data) await guardarValoresNfse(db, empresaId, d.id, "");
      else await guardarValoresNfse(db, empresaId, d.id, await arq.data.text());
    }, ate);
    lidos += g.feitos.length;
    if (g.parou) return { lidos, faltam: true };
  }
  return { lidos, faltam: true };
}

/**
 * Relê a fila do ADN do começo até onde a busca normal já chegou, só atrás dos eventos (as notas já estão
 * guardadas). Necessário uma vez: antes desta versão os eventos eram descartados. Salva o avanço a cada página.
 */
export async function relerEventos(args: {
  db: SupabaseClient;
  empresaId: string;
  desde: bigint;
  ateNsu: bigint;
  prazo: number;
  pagina: (nsu: bigint) => Promise<PaginaAdn>;
}): Promise<{ nsu: bigint; eventos: number; canceladas: number; terminou: boolean }> {
  let nsu = args.desde;
  let eventos = 0;
  let canceladas = 0;
  while (nsu < args.ateNsu) {
    if (Date.now() >= args.prazo) return { nsu, eventos, canceladas, terminou: false };
    const p = await args.pagina(nsu);
    const eventosDaPagina = p.documentos.filter((d) => !/NFSE/i.test(d.tipo));
    const { feitos } = await emGrupos(eventosDaPagina, PARALELO_ADN, (d) => guardarEventoAdn(args.db, args.empresaId, d));
    for (const ef of feitos) {
      if (ef) eventos++;
      if (ef === "cancelada" || ef === "substituida") canceladas++;
    }
    const proximo = p.fim || p.ultimoNsu <= nsu ? args.ateNsu : p.ultimoNsu;
    nsu = proximo > args.ateNsu ? args.ateNsu : proximo;
    const s = await args.db.from("adn_cursor").update({ eventos_nsu: nsu.toString() }).eq("empresa_id", args.empresaId);
    if (s.error) throw new Error(`cursor de eventos: ${s.error.message}`);
  }
  return { nsu, eventos, canceladas, terminou: true };
}
