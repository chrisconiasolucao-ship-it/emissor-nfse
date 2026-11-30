import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { auditar } from "@/lib/auditoria/audit";
import { segredoDoWorkerConfere } from "@/lib/auth/sessao";
import { config } from "@/lib/config";
import { abrirCertificadoDaEmpresa } from "@/lib/fila/portas-supabase";
import { sha256 } from "@/lib/importacao/planilha";
import { AdnClient } from "@/lib/nfse/adn-client";
import { guardarEventoAdn, guardarValoresNfse, lerValoresPendentes, relerEventos } from "@/lib/nfse/adn-eventos";
import { lerNfse, type ModeloNota } from "@/lib/nfse/nfse-parser";
import { inserirComResumo, resumoDaNfse } from "@/lib/nfse/resumo-documento";
import { aprenderDaNfse } from "@/lib/cadastros/aprender";
import { agenteMtls, transporteHttps } from "@/lib/nfse/sefin-client";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Busca no ADN as notas emitidas para/por cada empresa (AT-019, AT-021). Guarda o XML como documento
 * de origem (SHA-256 único: rodar duas vezes não duplica, AT-031) para servir de modelo.
 * Pode ser chamada pelo pg_cron (1x/dia) ou pela tela Importar com ?empresa=<id>.
 */
export async function POST(req: Request) {
  const c = config();
  if (!segredoDoWorkerConfere(req.headers.get("x-worker-secret"), c.WORKER_SECRET)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }
  const db = supabaseAdmin();
  const dono = randomUUID();
  const { data: pegou } = await db.rpc("fn_adquirir_lease", { p_nome: "adn", p_segundos: 290, p_dono: dono });
  if (!pegou) return NextResponse.json({ ocupado: true });
  const so = new URL(req.url).searchParams.get("empresa");
  // releitura de eventos antigos e leitura de valores ficam com até ~2,5 min por chamada; o resto continua na próxima
  const prazoExtra = Date.now() + 150_000;
  const relatorio: Record<string, unknown>[] = [];
  try {
    let q = db.from("empresa").select("id, cnpj").eq("ativa", true).eq("pausada", false);
    if (so) q = q.eq("id", so);
    const { data: empresas, error } = await q;
    if (error) throw new Error(error.message);
    for (const e of empresas ?? []) {
      try {
        const cert = await abrirCertificadoDaEmpresa(db, e.id);
        const adn = new AdnClient(c.ADN_BASE_URL, transporteHttps(agenteMtls(cert.pfx, cert.senha)));
        let lido = await db.from("adn_cursor").select("ultimo_nsu, eventos_nsu").eq("empresa_id", e.id).maybeSingle();
        // banco ainda sem a 0028: segue como antes, sem releitura
        if (lido.error) lido = (await db.from("adn_cursor").select("ultimo_nsu").eq("empresa_id", e.id).maybeSingle()) as typeof lido;
        const cur = lido.data as { ultimo_nsu: number | string; eventos_nsu?: number | string | null } | null;
        let nsu = BigInt(String(cur?.ultimo_nsu ?? 0));
        // Eventos (cancelamentos) que as buscas antigas descartaram: relê a fila já percorrida, uma vez.
        let eventosOk = true;
        const extra: Record<string, unknown> = {};
        if (cur && cur.eventos_nsu != null) {
          const ev = BigInt(String(cur.eventos_nsu));
          if (ev < nsu) {
            try {
              const r = await relerEventos({ db, empresaId: e.id, desde: ev, ateNsu: nsu, prazo: prazoExtra, pagina: (n) => adn.pagina(e.cnpj, n) });
              eventosOk = r.terminou;
              extra.releitura = { eventos: r.eventos, canceladas: r.canceladas, terminou: r.terminou };
            } catch (err) {
              eventosOk = false;
              extra.releitura = { erro: err instanceof Error ? err.message : String(err) };
            }
          }
        } else if (cur) eventosOk = false; // banco sem a 0028
        let novos = 0;
        let repetidos = 0;
        let eventos = 0;
        const cadastros = { tomadores: 0, servicos: 0 };
        for await (const d of adn.todos(e.cnpj, nsu)) {
          nsu = d.nsu > nsu ? d.nsu : nsu;
          if (!/NFSE/i.test(d.tipo)) {
            try {
              if (await guardarEventoAdn(db, e.id, d)) eventos++;
            } catch {
              eventosOk = false; // sem a tabela (0028) ou falha: a releitura pega depois
            }
            continue;
          }
          const xml = Buffer.from(d.xml, "utf8");
          const hash = sha256(xml);
          const caminho = `${e.id}/adn/${hash}.xml`;
          const up = await db.storage.from("documentos").upload(caminho, xml, { contentType: "application/xml", upsert: false });
          if (up.error && !/exists|duplicate/i.test(up.error.message)) throw new Error(`Storage: ${up.error.message}`);
          let modelo: ModeloNota | null = null;
          try { modelo = lerNfse(d.xml); } catch { /* XML fora do padrão fica guardado, mas não aparece como modelo */ }
          const base = { empresa_id: e.id, tipo: "xml_origem", storage_path: caminho, sha256: hash, tamanho: xml.length, content_type: "application/xml", nome_original: d.chaveAcesso ? `${d.chaveAcesso}.xml` : null };
          const ins = await inserirComResumo((l) => db.from("documento").insert(l).select("id").single(), base, modelo ? resumoDaNfse(modelo, e.cnpj) : null);
          if (ins.error?.code === "23505") repetidos++;
          else if (ins.error) throw new Error(ins.error.message);
          else {
            novos++;
            const docId = (ins.data as { id?: string } | null)?.id;
            if (docId) try { await guardarValoresNfse(db, e.id, docId, d.xml); } catch { /* lido depois por lerValoresPendentes */ }
            if (modelo) try {
              // nota emitida pela empresa alimenta os cadastros de tomadores e serviços (nunca sobrescreve)
              const a = await aprenderDaNfse(db, { id: e.id, cnpj: e.cnpj }, modelo, "adn");
              if (a.tomador === "novo") cadastros.tomadores++;
              if (a.servico === "novo") cadastros.servicos++;
            } catch {
              /* XML fora do padrão fica guardado, mas não aparece como modelo */
            }
          }
        }
        await db.from("adn_cursor").upsert({ empresa_id: e.id, ultimo_nsu: nsu.toString(), atualizado_em: new Date().toISOString() });
        if (eventosOk) await db.from("adn_cursor").update({ eventos_nsu: nsu.toString() }).eq("empresa_id", e.id);
        else if (!cur) await db.from("adn_cursor").update({ eventos_nsu: "0" }).eq("empresa_id", e.id);
        // ISS e retenções das notas guardadas antes desta versão
        if (Date.now() < prazoExtra) {
          try {
            extra.valores = await lerValoresPendentes(db, e.id, prazoExtra);
          } catch (err) {
            extra.valores = { erro: err instanceof Error ? err.message : String(err) };
          }
        }
        await auditar(db, { empresaId: e.id, acao: "consulta_adn", entidade: "empresa", entidadeId: e.id, depois: { ultimo_nsu: nsu.toString(), novos, repetidos, eventos, cadastros, ...extra } });
        relatorio.push({ empresa: e.id, novos, repetidos, eventos, cadastros, ultimoNsu: nsu.toString(), ...extra });
      } catch (err) {
        relatorio.push({ empresa: e.id, erro: err instanceof Error ? err.message : String(err) });
      }
    }
    return NextResponse.json({ empresas: relatorio });
  } finally {
    await db.rpc("fn_liberar_lease", { p_nome: "adn", p_dono: dono });
  }
}
