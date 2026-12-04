import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { auditar } from "@/lib/auditoria/audit";
import { segredoDoWorkerConfere } from "@/lib/auth/sessao";
import { config } from "@/lib/config";
import { abrirCertificadoDaEmpresa } from "@/lib/fila/portas-supabase";
import { sha256 } from "@/lib/importacao/planilha";
import { AdnClient } from "@/lib/nfse/adn-client";
import { guardarEventoAdn, guardarValoresNfse, lerValoresPendentes, PARALELO_ADN, relerEventos } from "@/lib/nfse/adn-eventos";
import { rodadaAdn, type Guardado } from "@/lib/nfse/adn-rodada";
import { lerNfse, type ModeloNota } from "@/lib/nfse/nfse-parser";
import { inserirComResumo, resumoDaNfse } from "@/lib/nfse/resumo-documento";
import { aprenderDaNfse, novoMemoCadastros } from "@/lib/cadastros/aprender";
import { agenteMtls, transporteHttps } from "@/lib/nfse/sefin-client";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Tempo de trabalho por chamada: abaixo do limite de 300 s da Vercel, com folga para salvar e responder. */
const PRAZO_PADRAO_S = 240;

/**
 * Busca no ADN as notas emitidas para/por cada empresa (AT-019, AT-021). Guarda o XML como documento
 * de origem (SHA-256 único: rodar duas vezes não duplica, AT-031) para servir de modelo.
 * Pode ser chamada pelo pg_cron (1x/dia) ou pela tela Importar com ?empresa=<id>&segundos=<prazo>.
 * Trabalha em rodadas com prazo: o cursor é salvo a cada página e a resposta diz se chegou ao fim
 * (fim=false: chamar de novo continua de onde parou).
 */
export async function POST(req: Request) {
  const c = config();
  if (!segredoDoWorkerConfere(req.headers.get("x-worker-secret"), c.WORKER_SECRET)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }
  const url = new URL(req.url);
  const so = url.searchParams.get("empresa");
  const pedido = Number(url.searchParams.get("segundos"));
  const prazoS = Number.isFinite(pedido) && pedido >= 10 ? Math.min(pedido, PRAZO_PADRAO_S) : PRAZO_PADRAO_S;
  const limite = Date.now() + prazoS * 1000;

  const db = supabaseAdmin();
  const dono = randomUUID();
  const { data: pegou } = await db.rpc("fn_adquirir_lease", { p_nome: "adn", p_segundos: prazoS + 50, p_dono: dono });
  if (!pegou) return NextResponse.json({ ocupado: true });
  const relatorio: Record<string, unknown>[] = [];
  try {
    let q = db.from("empresa").select("id, cnpj").eq("ativa", true).eq("pausada", false).is("emissao_encerrada_em", null);
    if (so) q = q.eq("id", so);
    const { data: empresas, error } = await q;
    if (error) throw new Error(error.message);
    for (const e of empresas ?? []) {
      const resta = limite - Date.now();
      if (resta < 5_000) {
        relatorio.push({ empresa: e.id, fim: false, pendente: true });
        continue;
      }
      const inicio = Date.now();
      try {
        const memo = novoMemoCadastros();
        const cert = await abrirCertificadoDaEmpresa(db, e.id);
        const adn = new AdnClient(c.ADN_BASE_URL, transporteHttps(agenteMtls(cert.pfx, cert.senha)));
        let lido = await db.from("adn_cursor").select("ultimo_nsu, eventos_nsu").eq("empresa_id", e.id).maybeSingle();
        // banco ainda sem a 0028: segue como antes, sem eventos
        if (lido.error) lido = (await db.from("adn_cursor").select("ultimo_nsu").eq("empresa_id", e.id).maybeSingle()) as typeof lido;
        const cur = lido.data as { ultimo_nsu: number | string; eventos_nsu?: number | string | null } | null;
        const comEventos = !cur || cur.eventos_nsu != null;
        const eventosAntes = cur?.eventos_nsu != null ? BigInt(String(cur.eventos_nsu)) : 0n;
        const nsuAntes = BigInt(String(cur?.ultimo_nsu ?? 0));
        let eventosOk = comEventos && eventosAntes >= nsuAntes; // a fila já percorrida já foi lida atrás de eventos
        let eventos = 0;
        const r = await rodadaAdn({
          desde: BigInt(String(cur?.ultimo_nsu ?? 0)),
          prazoMs: resta,
          paralelo: PARALELO_ADN,
          pagina: (nsu) => adn.pagina(e.cnpj, nsu),
          salvarCursor: async (nsu) => {
            const s = await db.from("adn_cursor").upsert({ empresa_id: e.id, ultimo_nsu: nsu.toString(), atualizado_em: new Date().toISOString() });
            if (s.error) throw new Error(`cursor: ${s.error.message}`);
          },
          guardar: async (d): Promise<Guardado> => {
            if (!/NFSE/i.test(d.tipo)) {
              // eventos (cancelamento, substituição...): guardados para tirar a nota dos totais
              if (comEventos) try { if (await guardarEventoAdn(db, e.id, d)) eventos++; } catch { eventosOk = false; }
              return { resultado: "ignorado" };
            }
            const xml = Buffer.from(d.xml, "utf8");
            const hash = sha256(xml);
            const caminho = `${e.id}/adn/${hash}.xml`;
            const up = await db.storage.from("documentos").upload(caminho, xml, { contentType: "application/xml", upsert: false });
            if (up.error && !/exists|duplicate/i.test(up.error.message)) throw new Error(`Storage: ${up.error.message}`);
            let modelo: ModeloNota | null = null;
            try { modelo = lerNfse(d.xml); } catch { /* XML fora do padrão fica guardado, mas não aparece como modelo */ }
            const competencia = modelo?.competencia ?? null;
            const base = { empresa_id: e.id, tipo: "xml_origem", storage_path: caminho, sha256: hash, tamanho: xml.length, content_type: "application/xml", nome_original: d.chaveAcesso ? `${d.chaveAcesso}.xml` : null };
            const ins = await inserirComResumo((l) => db.from("documento").insert(l).select("id").single(), base, modelo ? resumoDaNfse(modelo, e.cnpj) : null);
            if (ins.error?.code === "23505") return { resultado: "repetido", competencia };
            if (ins.error) throw new Error(ins.error.message);
            const docId = (ins.data as { id?: string } | null)?.id;
            // ISS/retenções e cadastros não dependem um do outro: vão ao banco ao mesmo tempo
            const [, a] = await Promise.all([
              docId && comEventos ? guardarValoresNfse(db, e.id, docId, d.xml).catch(() => false) /* lido depois por lerValoresPendentes */ : null,
              // nota emitida pela empresa alimenta os cadastros de tomadores e serviços (nunca sobrescreve)
              modelo ? aprenderDaNfse(db, { id: e.id, cnpj: e.cnpj }, modelo, "adn", memo).catch(() => null) : null,
            ]);
            return { resultado: "novo", competencia, tomadorNovo: a?.tomador === "novo", servicoNovo: a?.servico === "novo" };
          },
        });
        // Depois das notas novas, no tempo que sobrar: (1) reler uma vez a fila antiga atrás dos cancelamentos que as
        // buscas antigas descartaram; (2) ler ISS e retenções dos XMLs guardados antes. Cada chamada anda um pedaço.
        let etapa: string | null = null;
        let extrasFim = !comEventos;
        if (comEventos && r.fim) {
          try {
            if (!eventosOk) {
              const rr = eventosAntes < nsuAntes
                ? await relerEventos({ db, empresaId: e.id, desde: eventosAntes, ateNsu: nsuAntes, prazo: limite, pagina: (n) => adn.pagina(e.cnpj, n) })
                : { terminou: true, eventos: 0, canceladas: 0 };
              eventos += rr.eventos;
              eventosOk = rr.terminou;
              if (!rr.terminou) etapa = "cancelamentos";
            }
            if (eventosOk) await db.from("adn_cursor").update({ eventos_nsu: r.ultimoNsu.toString() }).eq("empresa_id", e.id);
            if (eventosOk) {
              const v = await lerValoresPendentes(db, e.id, limite);
              if (v.faltam) etapa = "impostos";
              extrasFim = !v.faltam;
            }
          } catch (err) {
            etapa = `erro: ${err instanceof Error ? err.message : String(err)}`;
            extrasFim = true; // não prende a tela; a próxima busca tenta de novo
          }
        }
        const fim = r.fim && extrasFim;
        const segundos = Math.round((Date.now() - inicio) / 100) / 10;
        const resumo = { segundos, ultimo_nsu: r.ultimoNsu.toString(), novos: r.novos, repetidos: r.repetidos, eventos, cadastros: r.cadastros, competencia: r.competencia, fim, etapa };
        if (r.novos || r.repetidos || eventos || fim) await auditar(db, { empresaId: e.id, acao: "consulta_adn", entidade: "empresa", entidadeId: e.id, depois: resumo });
        relatorio.push({ empresa: e.id, segundos, novos: r.novos, repetidos: r.repetidos, eventos, cadastros: r.cadastros, ultimoNsu: r.ultimoNsu.toString(), competencia: r.competencia, fim, etapa });
      } catch (err) {
        relatorio.push({ empresa: e.id, erro: err instanceof Error ? err.message : String(err) });
      }
    }
    return NextResponse.json({ empresas: relatorio });
  } finally {
    await db.rpc("fn_liberar_lease", { p_nome: "adn", p_dono: dono });
  }
}
