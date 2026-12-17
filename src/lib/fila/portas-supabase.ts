import "server-only";
import { CCLASSTRIB_LOCACAO, CINDOP_LOCACAO, type DadosLocacao } from "@/lib/locacao/locacao";
import { aliquotaDaNota } from "@/lib/das/aliquota-nota";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { auditar, logSeguranca } from "@/lib/auditoria/audit";
import { config } from "@/lib/config";
import { chaveMestra, decifrarArquivo, decifrarTexto, type Cifrado, type MetaCifra } from "@/lib/crypto/cert-vault";
import { abrirPfx, exigirValido } from "@/lib/crypto/pfx";
import { logoDaEmpresa } from "@/lib/empresa/logo";
import { itensDoCodigo } from "@/lib/catalogo";
import { correlacaoVigente, modoIbsCbsDaEmpresa, type EntradaIbsCbs } from "@/lib/nfse/ibscbs";
import { opSimpNacDoRegime } from "@/lib/empresa/regime";
import { guardarValoresNfse } from "@/lib/nfse/adn-eventos";
import { SefinClient, agenteMtls, transporteHttps } from "@/lib/nfse/sefin-client";
import { urlSefinDoLeiaute } from "@/lib/nfse/dps-builder";
import { SemCertificado, type ContextoNota, type NotaNaFila, type Portas } from "./worker";

/**
 * Implementação real das portas do worker: banco e Storage do Supabase (service role) e Sefin com mTLS.
 * Arquivo fora do manifest do DESIGN (registrado no BUILD_REPORT): separa o adaptador da regra do worker.
 */
type Linha = Record<string, unknown>;
const s = (v: unknown) => (v == null ? null : String(v));

/**
 * Dados de IBS/CBS da nota (NT 009). Só é chamado com o envio ligado: assim o worker não depende das colunas
 * da migration 0019 enquanto NFSE_IBSCBS_SIMPLES = desligado.
 */
/**
 * Alíquota do Simples que o TEU DAS guardou para o mês da nota (0032), pelo anexo da atividade. Sem a tabela,
 * sem linha ou com erro, null: a nota usa a do cadastro da empresa, como antes.
 */
async function aliquotaGuardadaDoMes(db: SupabaseClient, nota: Linha): Promise<string | null> {
  const mes = `${String(nota.competencia).slice(0, 7)}-01`;
  const { data: linhas, error } = await db.from("das_aliquota").select("anexo, aliquota").eq("empresa_id", nota.empresa_id).eq("competencia", mes);
  if (error || !linhas || linhas.length === 0) return null;
  let cativ: string | null = null;
  if (nota.servico_id) {
    const { data: sv } = await db.from("servico").select("cativ_sn").eq("empresa_id", nota.empresa_id).eq("id", nota.servico_id).maybeSingle();
    cativ = s(sv?.cativ_sn)?.trim() || null;
  }
  if (!cativ) {
    const { data: emp } = await db.from("empresa").select("cativ_sn").eq("id", nota.empresa_id).maybeSingle();
    cativ = s(emp?.cativ_sn)?.trim() || null;
  }
  return aliquotaDaNota(linhas as { anexo: string; aliquota: number | string }[], cativ);
}

export async function entradaIbsCbs(db: SupabaseClient, nota: Linha, opSimpNac: 1 | 2 | 3): Promise<EntradaIbsCbs> {
  const { data: emp, error: e1 } = await db.from("empresa").select("regime_ibscbs_sn, cativ_sn").eq("id", nota.empresa_id).single();
  if (e1 || !emp) throw new Error(`não leu o regime do IBS/CBS da empresa: ${e1?.message}`);
  // serviço da nota; nota de planilha (sem serviço) usa o serviço cadastrado com o mesmo código e NBS, se for um só
  let q = db.from("servico").select("cclasstrib, cind_op, cativ_sn").eq("empresa_id", nota.empresa_id);
  q = nota.servico_id
    ? q.eq("id", nota.servico_id)
    : q.eq("codigo_tributacao_nacional", String(nota.codigo_tributacao_nacional)).eq("ativo", true);
  const { data: svs, error: e2 } = await q;
  if (e2) throw new Error(`não leu o IBS/CBS do serviço: ${e2.message}`);
  const comIbs = (svs ?? [])
    .map((sv) => ({ cClassTrib: s(sv.cclasstrib)?.trim() || null, cIndOp: s(sv.cind_op)?.trim() || null, cAtvSN: s(sv.cativ_sn)?.trim() || null }))
    .filter((sv) => sv.cClassTrib || sv.cIndOp || sv.cAtvSN);
  const distintos = new Set(comIbs.map((sv) => JSON.stringify(sv)));
  const servico: EntradaIbsCbs["servico"] = distintos.size === 1 ? comIbs[0]! : null;
  let correlacao: EntradaIbsCbs["correlacao"] = [];
  let consulta = "";
  if (nota.codigo_nbs) {
    const { data: cr, error: e3 } = await db
      .from("correlacao_ibscbs")
      .select("ind_op, cclasstrib, inicio_vigencia")
      .in("item", itensDoCodigo(String(nota.codigo_tributacao_nacional)))
      .eq("nbs", String(nota.codigo_nbs));
    if (e3) throw new Error(`não leu a correlação do IBS/CBS: ${e3.message}`);
    correlacao = correlacaoVigente(
      (cr ?? []).map((c) => ({ indOp: String(c.ind_op), cClassTrib: String(c.cclasstrib), inicioVigencia: String(c.inicio_vigencia) })),
      String(nota.competencia),
    );
    consulta = `código ${String(nota.codigo_tributacao_nacional)}, NBS ${String(nota.codigo_nbs)}, competência ${String(nota.competencia)}: ${(cr ?? []).length} linha(s) na tabela, ${correlacao.length} vigente(s)`;
  } else consulta = `nota sem NBS (código ${String(nota.codigo_tributacao_nacional)})`;
  const codigos = [...new Set([...correlacao.map((c) => c.cClassTrib), ...(servico?.cClassTrib ? [servico.cClassTrib] : [])])];
  const cstDoCclasstrib: Record<string, string> = {};
  if (codigos.length) {
    const { data: cc, error: e4 } = await db.from("cclasstrib").select("codigo, cst").in("codigo", codigos);
    if (e4) throw new Error(`não leu a tabela cClassTrib: ${e4.message}`);
    for (const c of cc ?? []) cstDoCclasstrib[String(c.codigo)] = String(c.cst);
  }
  const reg = Number.parseInt(String(emp.regime_ibscbs_sn ?? 1), 10);
  return {
    opSimpNac,
    regimeIbsCbsSn: reg === 2 || reg === 3 ? reg : 1,
    cAtvSnEmpresa: s(emp.cativ_sn)?.trim() || null,
    servico,
    correlacao,
    cstDoCclasstrib,
    consulta,
  };
}

async function rpc(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

export function notaDaFila(l: Linha): NotaNaFila {
  return {
    empresaId: String(l.empresa_id),
    id: String(l.id),
    idDps: String(l.id_dps),
    serieDps: String(l.serie_dps),
    numeroDps: BigInt(String(l.numero_dps)),
    tentativas: Number.parseInt(String(l.tentativas ?? 0), 10),
    criadaEm: l.criado_em ? new Date(String(l.criado_em)) : undefined,
  };
}

/** De onde vem o certificado usado pela empresa: o próprio e-CNPJ, o do responsável legal ou o do procurador. */
export type OrigemCertificado = "empresa" | "responsavel" | "procurador";

/**
 * Qual certificado a empresa usa (0027): empresa.certificado_uso = "proprio" (o guardado na empresa: e-CNPJ
 * dela ou do responsável legal) ou "procurador" (certificado_conta, um para várias empresas da conta).
 * Baixa o pfx cifrado, decifra com a chave fora do banco e confere validade (AT-007, AT-011, AT-013).
 */
export async function abrirCertificadoDaEmpresa(db: SupabaseClient, empresaId: string) {
  const c = config();
  const { data: emp } = await db.from("empresa").select("certificado_uso, certificado_conta_id").eq("id", empresaId).maybeSingle();
  const procurador = emp?.certificado_uso === "procurador" && emp.certificado_conta_id;
  const { data: cert, error } = procurador
    ? await db.from("certificado_conta").select("storage_path, pfx_cripto, senha_cripto, sha256").eq("id", String(emp.certificado_conta_id)).eq("ativo", true).maybeSingle()
    : await db.from("certificado").select("storage_path, pfx_cripto, senha_cripto, sha256, tipo").eq("empresa_id", empresaId).eq("ativo", true).maybeSingle();
  if (error) throw new Error(`não leu o certificado: ${error.message}`);
  if (!cert) throw new SemCertificado(procurador ? "O certificado do procurador escolhido para a empresa não está mais ativo" : undefined);
  const arq = await db.storage.from("certificados").download(String(cert.storage_path));
  if (arq.error || !arq.data) throw new Error(`não baixou o certificado: ${arq.error?.message ?? "vazio"}`);
  const chave = chaveMestra(c.CERT_MASTER_KEY);
  const pfx = decifrarArquivo(Buffer.from(await arq.data.arrayBuffer()), cert.pfx_cripto as MetaCifra, chave);
  // o AES-GCM já recusa arquivo adulterado; o SHA-256 gravado é o do certificado (DER) que foi enviado
  const senha = decifrarTexto(cert.senha_cripto as Cifrado, chave);
  const aberto = abrirPfx(pfx, senha);
  if (aberto.sha256 !== String(cert.sha256).trim()) {
    throw new Error("o certificado guardado no Storage não é o que foi enviado (SHA-256 diferente)");
  }
  const origem: OrigemCertificado = procurador ? "procurador" : (cert as { tipo?: string }).tipo === "responsavel" ? "responsavel" : "empresa";
  return { pfx, senha, aberto: exigirValido(aberto), origem };
}

export function portasSupabase(db: SupabaseClient, dono: string): Portas {
  const c = config();
  return {
    agora: () => new Date(),
    ambiente: c.NFSE_AMBIENTE,
    leiaute: c.NFSE_LEIAUTE,
    retryMinutos: c.RETRY_MINUTOS,
    modoIbsCbs: c.NFSE_IBSCBS_SIMPLES,

    async pegarProximaNota() {
      const data = (await rpc(db, "fn_pegar_proxima_nota", {})) as Linha[] | Linha | null;
      const l = Array.isArray(data) ? data[0] : data;
      return l && l.id ? notaDaFila(l) : null;
    },

    async carregarContexto(n): Promise<ContextoNota> {
      const { data: nota, error } = await db
        .from("nota")
        .select("*, empresa:empresa_id(cnpj, cod_municipio, regime, op_simp_nac, inscricao_municipal, aliquota_simples, regime_iss, p_trib_fed, p_trib_est, p_trib_mun), tomador:tomador(*)")
        .eq("empresa_id", n.empresaId)
        .eq("id", n.id)
        .single();
      if (error || !nota) throw new Error(`não leu a nota ${n.id}: ${error?.message}`);
      const e = nota.empresa as Linha;
      const t = nota.tomador as Linha;
      let substitui: ContextoNota["substitui"] = null;
      if (nota.nota_substituida_id) {
        const { data: antiga } = await db.from("nota").select("chave_acesso").eq("empresa_id", n.empresaId).eq("id", nota.nota_substituida_id).single();
        if (!antiga?.chave_acesso) throw new Error("nota substituída sem chave de acesso");
        substitui = {
          notaId: String(nota.nota_substituida_id),
          chave: String(antiga.chave_acesso),
          codigoMotivo: String(nota.codigo_motivo_substituicao) as NonNullable<ContextoNota["substitui"]>["codigoMotivo"],
          motivo: String(nota.motivo_substituicao),
          pedidoPor: String(nota.criado_por),
        };
      }
      const opSimpNac = opSimpNacDoRegime(s(e.regime));
      // Regime Normal: IBS/CBS sempre; Simples/MEI: conforme a chave NFSE_IBSCBS_SIMPLES
      const locacao = nota.locacao ? (nota.locacao as DadosLocacao) : null;
      let ibscbs = modoIbsCbsDaEmpresa(c.NFSE_IBSCBS_SIMPLES, opSimpNac) === "desligado" && !locacao ? null : await entradaIbsCbs(db, nota as Linha, opSimpNac);
      // aluguel: redução de 70% (cClassTrib 200027) e operação com imóvel (020101), sem o regime antigo de 3,65%
      if (ibscbs && locacao) ibscbs = { ...ibscbs, servico: { ...(ibscbs.servico ?? {}), cClassTrib: CCLASSTRIB_LOCACAO, cIndOp: CINDOP_LOCACAO } };
      const { data: mun } = await db.from("municipio_situacao").select("*").eq("cod_ibge", e.cod_municipio).maybeSingle();
      const aliquotaDoMes = await aliquotaGuardadaDoMes(db, nota as Linha);
      return {
        empresa: {
          cnpj: String(e.cnpj),
          codMunicipio: String(e.cod_municipio),
          opSimpNac,
          regime: s(e.regime),
          pTotTrib: { fed: s(e.p_trib_fed), est: s(e.p_trib_est), mun: s(e.p_trib_mun) },
          inscricaoMunicipal: s(e.inscricao_municipal),
          aliquotaSimples: aliquotaDoMes ?? (e.aliquota_simples === null || e.aliquota_simples === undefined ? null : String(e.aliquota_simples)),
          regimeIss: e.regime_iss === "sociedade_profissionais" ? "sociedade_profissionais" : "normal",
        },
        municipio: mun
          ? { codIbge: String(mun.cod_ibge), nome: String(mun.nome), uf: String(mun.uf), ativoOperacional: Boolean(mun.ativo_operacional), emissorNacional: Boolean(mun.emissor_nacional) }
          : null,
        competencia: String(nota.competencia),
        substitui,
        ibscbs,
        dados: {
          tomador: {
            tipoDocumento: t.tipo_documento === "CNPJ" ? "CNPJ" : "CPF",
            documento: String(t.documento),
            nome: String(t.nome),
            email: s(t.email),
            telefone: s(t.telefone),
            endereco:
              t.cep && t.cod_municipio && t.logradouro
                ? { codMunicipio: String(t.cod_municipio), cep: String(t.cep), logradouro: String(t.logradouro), numero: s(t.numero) ?? "S/N", complemento: s(t.complemento), bairro: s(t.bairro) ?? "NÃO INFORMADO" }
                : null,
          },
          servico: {
            codMunicipioPrestacao: s(nota.cod_municipio_prestacao) ?? String(e.cod_municipio),
            codigoTributacaoNacional: String(nota.codigo_tributacao_nacional),
            codigoNbs: s(nota.codigo_nbs),
            descricao: String(nota.descricao),
          },
          locacao,
          valores: {
            valorServico: String(nota.valor_servico),
            issRetido: Boolean(nota.iss_retido),
            aliquotaIss: s(nota.aliquota_iss),
            retencoes: { inss: s(nota.pct_ret_inss), irrf: s(nota.pct_ret_irrf), csll: s(nota.pct_ret_csll), pis: s(nota.pct_ret_pis), cofins: s(nota.pct_ret_cofins) },
          },
        },
      };
    },

    abrirCertificado: (empresaId) => abrirCertificadoDaEmpresa(db, empresaId),

    sefin(cert, leiaute) {
      const base = leiaute ? urlSefinDoLeiaute(c.SEFIN_BASE_URL, c.NFSE_AMBIENTE, leiaute) : c.SEFIN_BASE_URL;
      return new SefinClient(base, transporteHttps(agenteMtls(cert.pfx, cert.senha)));
    },

    logoEmpresa: (empresaId) => logoDaEmpresa(db, empresaId),

    async nomeMunicipio(cod) {
      const { data } = await db.from("municipio_situacao").select("nome, uf").eq("cod_ibge", cod).maybeSingle();
      return data ? `${String(data.nome)} / ${String(data.uf)}` : null;
    },

    async guardarDocumento(n, tipo, conteudo, contentType) {
      const hash = createHash("sha256").update(conteudo).digest("hex");
      const ext = tipo === "danfse" ? "pdf" : "xml";
      const caminho = `${n.empresaId}/notas/${n.id}/${tipo}-${hash.slice(0, 12)}.${ext}`;
      const up = await db.storage.from("documentos").upload(caminho, conteudo, { contentType, upsert: false });
      if (up.error && !/exists|duplicate/i.test(up.error.message)) throw new Error(`Storage: ${up.error.message}`);
      const ja = await db.from("documento").select("id").eq("empresa_id", n.empresaId).eq("tipo", tipo).eq("sha256", hash).maybeSingle();
      if (ja.data) return String(ja.data.id);
      const { data, error } = await db
        .from("documento")
        .insert({ empresa_id: n.empresaId, tipo, storage_path: caminho, sha256: hash, tamanho: conteudo.length, content_type: contentType, nota_id: n.id })
        .select("id")
        .single();
      if (error) throw new Error(`documento: ${error.message}`);
      // valores do XML autorizado (ISS, retenções, CBS e IBS) já ficam lidos para os relatórios; se falhar,
      // o worker do ADN lê depois (fn_documentos_sem_valores)
      if (tipo === "xml_autorizado") await guardarValoresNfse(db, n.empresaId, String(data.id), conteudo.toString("utf8")).catch(() => undefined);
      return String(data.id);
    },

    async reagendar(n, erro) {
      return String(await rpc(db, "fn_reagendar", { p_empresa_id: n.empresaId, p_id: n.id, p_erro: erro, p_minutos: c.RETRY_MINUTOS }));
    },
    async marcarRejeitada(n, codigo, motivo) {
      await rpc(db, "fn_marcar_rejeitada", { p_empresa_id: n.empresaId, p_id: n.id, p_codigo: codigo, p_motivo: motivo });
    },
    async marcarAutorizada(n, a) {
      await rpc(db, "fn_marcar_autorizada", {
        p_empresa_id: n.empresaId,
        p_id: n.id,
        p_chave: a.chave,
        p_numero_nfse: a.numeroNfse,
        p_autorizada_em: new Date().toISOString(),
        p_documento_id: a.documentoId,
        p_danfse_documento_id: a.danfseDocumentoId,
      });
    },
    async pausarEmpresa(empresaId, motivo) {
      await rpc(db, "fn_pausar_empresa", { p_empresa_id: empresaId, p_motivo: motivo });
    },
    async renumerarDps(n) {
      return String(await rpc(db, "fn_renumerar_dps", { p_empresa_id: n.empresaId, p_id: n.id }));
    },
    async devolverParaFila(n) {
      await rpc(db, "fn_devolver_para_fila", { p_empresa_id: n.empresaId, p_id: n.id });
    },
    async registrarUsoCertificado(n, cert) {
      await logSeguranca(db, { evento: "uso_certificado", empresaId: n.empresaId, alvo: n.id, detalhe: { certificado_sha256: cert.sha256, id_dps: n.idDps, worker: dono } });
      await auditar(db, { empresaId: n.empresaId, acao: "uso_certificado", entidade: "nota", entidadeId: n.id, depois: { certificado_sha256: cert.sha256, id_dps: n.idDps } });
    },
    async registrarSubstituicao(n, sub) {
      await rpc(db, "fn_registrar_evento", {
        p_empresa_id: n.empresaId,
        p_nota_id: sub.notaId,
        p_tipo: "substituicao",
        p_codigo_motivo: sub.codigoMotivo,
        p_motivo: sub.motivo,
        p_quem: sub.pedidoPor,
        p_protocolo: null,
        p_documento_id: null,
        p_nota_substituta_id: n.id,
        p_ip: null,
      });
    },
    async auditar(n, acao, depois) {
      await auditar(db, { empresaId: n.empresaId, acao, entidade: "nota", entidadeId: n.id, depois });
    },
  };
}
