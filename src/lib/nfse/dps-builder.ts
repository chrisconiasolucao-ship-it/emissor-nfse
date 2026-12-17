import { dinheiro, lerValor } from "@/lib/money";
import { montarIdDps } from "./dps-id";
import type { IbsCbsDps } from "./ibscbs";
import { lerPercentual, tipoRetPisCofins, valoresRetencao, type PercentuaisRetencao } from "./retencoes";
import { dataHoraBrasilia, el, esc, grupo } from "./xml";
import { pisCofinsProprio } from "@/lib/empresa/regime";
import { descontoProporcional, ehLocacao, ErroLocacao, grupoImovel, NBS_NAO_RESIDENCIAL, NBS_RESIDENCIAL, valorServicoLocacao, type DadosLocacao } from "@/lib/locacao/locacao";

/**
 * Monta o XML da DPS v1.01 (esquema da produção restrita de 24/11/2026). O grupo IBS/CBS só sai quando `ibscbs`
 * vem preenchido (ver ./ibscbs.ts; desligado por padrão até o Release 4 da NT 009).
 * Regras aplicadas para emitente = prestador (tpEmit 1): nome e endereço do prestador não são
 * informados (vêm do cadastro nacional). Pontos marcados "validar na restrita" dependem das regras
 * de negócio da Sefin, que os XSDs não mostram.
 */
export const NS_NFSE = "http://www.sped.fazenda.gov.br/nfse";
export const VERSAO_DPS = "1.01";
export const VER_APLIC = "TEUEMISSOR-1.0";

export type LeiauteDps = "1.00" | "1.01" | "1.02";

/** Início da produção do leiaute da reforma (NT 009 releases 1–3): 07/12/2026 00:00 em Brasília. */
export const INICIO_LEIAUTE_101_PRODUCAO = new Date("2026-12-07T03:00:00Z");

/**
 * Leiaute aceito por ambiente: a produção recebe o leiaute da reforma (v1.01, NT 009 releases 1–3)
 * a partir de 07/12/2026; antes disso recusava finNFSe/indDest com E1235. Se a Receita recusar o esquema
 * (E1235), o worker tenta uma vez o outro leiaute. NFSE_LEIAUTE força um leiaute sem novo deploy de código.
 */
export function leiautePadrao(ambiente: "restrita" | "producao", agora: Date = new Date()): LeiauteDps {
  // Produção restrita: desde 07/12/2026 (release 3 da NT 009) só aceita versao 1.02, no mesmo endereço.
  // Produção: a 1.02 é outro endereço (sefin.nfse.gov.br/v2); o atual segue na 1.01/1.00 durante a transição.
  if (ambiente === "restrita") return "1.02";
  return agora.getTime() >= INICIO_LEIAUTE_101_PRODUCAO.getTime() ? "1.01" : "1.00";
}

/** Endereço da Sefin da versão 1.02 na produção ("Ambiente 2", releases 1–3 da NT 009; mesmas rotas da atual). */
export const SEFIN_V2_PRODUCAO = "https://sefin.nfse.gov.br/v2";

/**
 * Endereço da Sefin para o leiaute: na produção a 1.02 fica em /v2; o resto (e a produção restrita,
 * que tem um endereço só) usa o configurado.
 */
export function urlSefinDoLeiaute(baseConfigurada: string, ambiente: "restrita" | "producao", leiaute: LeiauteDps, v2 = SEFIN_V2_PRODUCAO): string {
  return ambiente === "producao" && leiaute === "1.02" ? v2 : baseConfigurada;
}

/**
 * Leiaute de uma empresa: na produção, o Regime Normal (opSimpNac 1) vai na 1.02 (com IBS/CBS, endereço /v2);
 * Simples e MEI seguem no endereço atual como antes. Na restrita, sempre 1.02.
 */
export function leiauteDaEmpresa(ambiente: "restrita" | "producao", opSimpNac: 1 | 2 | 3, agora: Date = new Date()): LeiauteDps {
  if (ambiente === "producao" && opSimpNac === 1) return "1.02";
  return leiautePadrao(ambiente, agora);
}

/** Versão da DPS dentro de um XML de NFS-e ou DPS (1.00, 1.01 ou 1.02); null se não achar. */
export function versaoDaDps(xml: string): LeiauteDps | null {
  const m = /<(?:\w+:)?DPS\b[^>]*\bversao="(1\.0[012])"/.exec(xml);
  return m ? (m[1] as LeiauteDps) : null;
}

/** O outro leiaute, para a segunda tentativa quando a Receita recusa o esquema (E1235). */
export function outroLeiaute(l: LeiauteDps): LeiauteDps {
  return l === "1.00" ? "1.01" : "1.00";
}

export type DadosDps = {
  ambiente: "restrita" | "producao";
  /** ausente = leiautePadrao(ambiente, emitidaEm) */
  leiaute?: LeiauteDps;
  emitidaEm: Date;
  serie: string;
  numero: bigint | number;
  competencia: string; // AAAA-MM-DD
  prestador: {
    cnpj: string;
    codMunicipio: string;
    /** 1 = não optante (Regime Normal: Lucro Presumido/Real), 2 = MEI, 3 = ME/EPP */
    opSimpNac: 1 | 2 | 3;
    /** empresa.regime; no Regime Normal decide o PIS/COFINS próprio (até a competência 12/2026) */
    regime?: string | null;
    aliquotaSimples?: string | null; // pTotTribSN (%), obrigatória para ME/EPP
    /** Regime Normal: percentuais aproximados de tributos (Lei 12.741) da empresa; sem nenhum, indTotTrib 0 */
    pTotTrib?: PercentuaisTributos | null;
    /** sociedade_profissionais = ISS fixo: regEspTrib 6, sem alíquota e sem ISS retido */
    regimeIss?: "normal" | "sociedade_profissionais" | null;
    inscricaoMunicipal?: string | null;
    telefone?: string | null;
    email?: string | null;
  };
  tomador: {
    tipoDocumento: "CPF" | "CNPJ";
    documento: string;
    nome: string;
    email?: string | null;
    telefone?: string | null;
    endereco?: { codMunicipio: string; cep: string; logradouro: string; numero: string; complemento?: string | null; bairro: string } | null;
  };
  servico: {
    codMunicipioPrestacao: string;
    codigoTributacaoNacional: string;
    codigoNbs?: string | null;
    descricao: string;
  };
  valores: {
    valorServico: string;
    issRetido: boolean;
    aliquotaIss?: string | null; // obrigatória quando retido
    /** percentuais retidos pelo tomador sobre o valor do serviço */
    retencoes?: PercentuaisRetencao | null;
  };
  /** IBS/CBS do Simples (NT 009). null/ausente = DPS sem nada de IBS/CBS. */
  ibscbs?: IbsCbsDps | null;
  /** Nota de aluguel (99.03): imóvel e valores; vServ sai de copropriedade × valor total. */
  locacao?: DadosLocacao | null;
  substituicao?: { chaveSubstituida: string; codigoMotivo: "01" | "02" | "03" | "04" | "05" | "99"; motivo?: string | null } | null;
};

/** Percentuais aproximados de tributos federais, estaduais e municipais (empresa.p_trib_*), em "13.45". */
export type PercentuaisTributos = { fed?: string | null; est?: string | null; mun?: string | null };

const so = (s: string) => s.replace(/\D/g, "");

function aliquotaXml(a: string): string {
  const v = lerValor(a);
  if (v.lessThan(0) || v.greaterThanOrEqualTo(10) || v.decimalPlaces() > 2) {
    throw new Error("alíquota do ISS precisa ter até 2 casas e ser menor que 10%");
  }
  return lerValor(a).toFixed(2);
}

function percentualTributo(v: string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "0.00";
  const n = lerValor(v);
  if (n.lessThan(0) || n.greaterThanOrEqualTo(100) || n.decimalPlaces() > 2) throw new ErroCadastroDps("percentual aproximado de tributos precisa ser de 0 a 99,99%");
  return lerValor(v).toFixed(2);
}

/**
 * totTrib: ME/EPP informa pTotTribSN (E0712 recusa indTotTrib para ME/EPP); MEI informa indTotTrib = 0.
 * Regime Normal: pTotTrib (federal, estadual, municipal) do cadastro da empresa; sem nenhum, indTotTrib = 0.
 */
export function totalTributos(p: DadosDps["prestador"]): string {
  if (p.opSimpNac === 2) return el("indTotTrib", "0");
  if (p.opSimpNac === 1) {
    const t = p.pTotTrib;
    if (!t || (!t.fed && !t.est && !t.mun)) return el("indTotTrib", "0");
    return grupo("pTotTrib", el("pTotTribFed", percentualTributo(t.fed)) + el("pTotTribEst", percentualTributo(t.est)) + el("pTotTribMun", percentualTributo(t.mun)));
  }
  if (p.aliquotaSimples === null || p.aliquotaSimples === undefined || p.aliquotaSimples === "") {
    throw new ErroCadastroDps("ME/EPP precisa da alíquota do Simples Nacional (%) no cadastro da empresa para emitir.");
  }
  const v = lerValor(p.aliquotaSimples);
  if (v.lessThan(0) || v.greaterThanOrEqualTo(100) || v.decimalPlaces() > 2) throw new ErroCadastroDps("alíquota do Simples precisa ser de 0 a 99,99%");
  return el("pTotTribSN", lerValor(p.aliquotaSimples).toFixed(2));
}

export class ErroCadastroDps extends Error {}

/** Grupo IBSCBS da DPS: indicador da operação e CST/cClassTrib; os valores a Sefin calcula (validar na restrita). */
export function grupoIbsCbs(i: IbsCbsDps | null | undefined, imovel = ""): string {
  if (!i) return "";
  return grupo("IBSCBS", el("cIndOp", i.cIndOp) + imovel + grupo("valores", grupo("trib", el("CST", i.cst) + el("cClassTrib", i.cClassTrib))));
}

/** ISS fixo no Simples (ex.: escritório contábil, LC 123 art. 18 §22-A): federais no SN, ISS por fora (validar na restrita). */
export const REG_AP_TRIB_SN_ISS_FIXO = "2";
/** CST do PIS/COFINS no grupo de retenção: optante do Simples não apura PIS/COFINS fora do DAS (validar na restrita). */
export const CST_PIS_COFINS_SIMPLES = "00";

/**
 * Grupo tribFed (retenções federais e, no Regime Normal até 12/2026, PIS/COFINS próprios) ou "" quando não há nada.
 * `proprio`: PIS/COFINS de apuração própria (CST e alíquotas do regime). Quando o tomador retém, vai o percentual
 * retido (os relatórios leem vPis/vCofins como retenção quando tpRetPisCofins diz retido, e o líquido bate);
 * no Lucro Presumido é o mesmo 0,65%/3%. Validar na restrita.
 */
export function tributosFederais(
  valorServico: string,
  bruto: PercentuaisRetencao | null | undefined,
  leiaute: LeiauteDps = "1.01",
  proprio?: { cst: string; pis: string; cofins: string } | null,
): string {
  // "1.5" do banco vira "1.50" (o esquema pede 2 casas)
  const pct: PercentuaisRetencao = {};
  for (const [t, v] of Object.entries(bruto ?? {})) if (v) pct[t as keyof PercentuaisRetencao] = lerPercentual(v);
  const v = valoresRetencao(valorServico, pct);
  const pis = Boolean(pct.pis), cofins = Boolean(pct.cofins), csll = Boolean(pct.csll);
  const tpRet = el("tpRetPisCofins", leiaute === "1.00" ? (pis || cofins ? "1" : "2") : tipoRetPisCofins(pis, cofins, csll));
  // retido pelo tomador: vai o percentual retido (é o que sai do valor líquido); senão, a alíquota própria do regime
  const aliqPis = proprio ? (pct.pis ?? lerPercentual(proprio.pis)!) : null;
  const aliqCofins = proprio ? (pct.cofins ?? lerPercentual(proprio.cofins)!) : null;
  const own = proprio ? valoresRetencao(valorServico, { pis: aliqPis, cofins: aliqCofins }) : null;
  const piscofins = proprio
    ? grupo(
        "piscofins",
        el("CST", proprio.cst) +
          el("vBCPisCofins", valorServico) +
          el("pAliqPis", aliqPis) +
          el("pAliqCofins", aliqCofins) +
          el("vPis", own!.pis) +
          el("vCofins", own!.cofins) +
          tpRet,
      )
    : pis || cofins || csll
      ? grupo(
          "piscofins",
          el("CST", CST_PIS_COFINS_SIMPLES) +
            (pis || cofins ? el("vBCPisCofins", valorServico) : "") +
            (pis ? el("pAliqPis", pct.pis!) : "") +
            (cofins ? el("pAliqCofins", pct.cofins!) : "") +
            (pis ? el("vPis", v.pis) : "") +
            (cofins ? el("vCofins", v.cofins) : "") +
            // v1.00 só tem 1 (retido) e 2 (não retido)
            tpRet,
        )
      : "";
  const corpo =
    piscofins +
    (pct.inss ? el("vRetCP", v.inss) : "") +
    (pct.irrf ? el("vRetIRRF", v.irrf) : "") +
    (csll ? el("vRetCSLL", v.csll) : "");
  return corpo ? grupo("tribFed", corpo) : "";
}

/** Confere a nota de aluguel e devolve o grupo <imovel> do IBSCBS (vazio quando não é aluguel). */
function imovelDaNota(d: DadosDps, v101: boolean): string {
  const aluguel = ehLocacao(d.servico.codigoTributacaoNacional);
  if (!aluguel) {
    if (d.locacao) throw new ErroCadastroDps("Os dados do imóvel só vão em nota de aluguel (código 99.03).");
    return "";
  }
  if (!d.locacao) throw new ErroCadastroDps("Nota de aluguel (código 99.03) precisa do imóvel: escolha o imóvel na Nova nota.");
  if (!v101) throw new ErroCadastroDps("Nota de aluguel só sai no leiaute da reforma (1.02).");
  if (!d.ibscbs) throw new ErroCadastroDps("Nota de aluguel sai sempre com o IBS/CBS: faltam os códigos do IBS/CBS.");
  if (!d.ibscbs.cIndOp.startsWith("02")) throw new ErroCadastroDps("Nota de aluguel usa indicador de operação de imóvel (02xxxx).");
  const nbs = d.locacao.residencial ? NBS_RESIDENCIAL : NBS_NAO_RESIDENCIAL;
  if (d.servico.codigoNbs && d.servico.codigoNbs !== NBS_RESIDENCIAL && d.servico.codigoNbs !== NBS_NAO_RESIDENCIAL) {
    throw new ErroCadastroDps("Nota de aluguel usa a NBS 1.1002.10.00 (residencial) ou 1.1002.20.00 (não residencial).");
  }
  if (d.servico.codigoNbs && d.servico.codigoNbs !== nbs) throw new ErroCadastroDps("A NBS da nota não bate com o tipo do imóvel (residencial ou não).");
  if (d.valores.issRetido) throw new ErroCadastroDps("Aluguel não tem ISS: desmarque o ISS retido.");
  try {
    return grupoImovel(d.locacao);
  } catch (e) {
    if (e instanceof ErroLocacao) throw new ErroCadastroDps(e.message);
    throw e;
  }
}

export function montarDps(d: DadosDps): { xml: string; idDps: string } {
  const idDps = montarIdDps(d.prestador.codMunicipio, d.prestador.cnpj, d.serie, d.numero);
  const aluguel = ehLocacao(d.servico.codigoTributacaoNacional) && d.locacao ? d.locacao : null;
  const vServ = aluguel ? valorServicoLocacao(aluguel) : dinheiro(d.valores.valorServico);
  if (!lerValor(vServ).greaterThan(0)) throw new Error("valor do serviço precisa ser maior que zero");
  if (d.servico.descricao.trim().length === 0 || d.servico.descricao.length > 2000) {
    throw new Error("descrição do serviço precisa ter de 1 a 2000 caracteres");
  }
  if (d.valores.issRetido && !d.valores.aliquotaIss) throw new Error("ISS retido exige alíquota");
  const issFixo = d.prestador.regimeIss === "sociedade_profissionais";
  if (issFixo && d.valores.issRetido) {
    throw new ErroCadastroDps("Empresa com ISS fixo (sociedade de profissionais) não tem ISS retido pelo tomador. Desmarque o ISS retido.");
  }
  const totTrib = totalTributos(d.prestador);
  const leiaute = d.leiaute ?? leiautePadrao(d.ambiente, d.emitidaEm);
  const v101 = leiaute !== "1.00"; // 1.01 e 1.02 têm a mesma DPS (a 1.02 só muda a versao, a chave da NFS-e e grupos que não usamos)
  if (!v101 && d.ibscbs) throw new ErroCadastroDps("IBS/CBS na DPS só no leiaute 1.01 (produção a partir de 07/12/2026). Desligue NFSE_IBSCBS_SIMPLES ou mude NFSE_LEIAUTE.");
  if (d.prestador.opSimpNac === 1 && !d.ibscbs && v101) throw new ErroCadastroDps("Empresa do Regime Normal emite com IBS/CBS: faltam os códigos do IBS/CBS da nota.");
  const imovel = imovelDaNota(d, v101);
  // códigos 99 (sem ISS e sem ICMS): não incidência do ISSQN (E0532), sem alíquota (E0602)
  const semIss = /^99\d{4}$/.test(d.servico.codigoTributacaoNacional);

  const t = d.tomador;
  const endToma = t.endereco
    ? grupo(
        "end",
        grupo("endNac", el("cMun", t.endereco.codMunicipio) + el("CEP", so(t.endereco.cep))) +
          el("xLgr", t.endereco.logradouro) +
          el("nro", t.endereco.numero) +
          el("xCpl", t.endereco.complemento) +
          el("xBairro", t.endereco.bairro),
      )
    : "";

  const subst = d.substituicao
    ? grupo(
        "subst",
        el("chSubstda", d.substituicao.chaveSubstituida) +
          el("cMotivo", d.substituicao.codigoMotivo) +
          el("xMotivo", d.substituicao.motivo),
      )
    : "";

  const regTrib =
    el("opSimpNac", String(d.prestador.opSimpNac)) +
    // ME/EPP: apuração de tributos federais e municipal pelo Simples (validar na restrita)
    (d.prestador.opSimpNac === 3 ? el("regApTribSN", issFixo ? REG_AP_TRIB_SN_ISS_FIXO : "1") : "") +
    el("regApIBSCBSSN", d.ibscbs?.regApIBSCBSSN ?? null) + // Release 4 da NT 009 (só no modo completo)
    el("regEspTrib", issFixo ? "6" : "0");

  const tribMun = semIss
    ? el("tribISSQN", "4") + el("tpRetISSQN", "1")
    : el("tribISSQN", "1") +
      el("tpRetISSQN", d.valores.issRetido ? "2" : "1") +
      (d.valores.issRetido && d.valores.aliquotaIss ? el("pAliq", aliquotaXml(d.valores.aliquotaIss)) : "");
  const descIncond = aluguel ? descontoProporcional(aluguel.descontoIncondicionado, aluguel.copropriedade) : null;
  const descCond = aluguel ? descontoProporcional(aluguel.descontoCondicionado, aluguel.copropriedade) : null;

  const infDps =
    el("tpAmb", d.ambiente === "producao" ? "1" : "2") +
    el("dhEmi", dataHoraBrasilia(d.emitidaEm)) +
    el("verAplic", VER_APLIC) +
    el("serie", d.serie) +
    el("nDPS", BigInt(d.numero).toString()) +
    el("dCompet", d.competencia) +
    el("tpEmit", "1") +
    (v101 ? el("finNFSe", "0") : "") + // NFS-e regular (só v1.01, reforma tributária)
    el("cLocEmi", d.prestador.codMunicipio) +
    subst +
    grupo(
      "prest",
      el("CNPJ", d.prestador.cnpj) +
        el("IM", d.prestador.inscricaoMunicipal) +
        el("fone", d.prestador.telefone ? so(d.prestador.telefone) : null) +
        el("email", d.prestador.email) +
        grupo("regTrib", regTrib),
    ) +
    grupo(
      "toma",
      el(t.tipoDocumento, so(t.documento)) +
        el("xNome", t.nome) +
        endToma +
        el("fone", t.telefone ? so(t.telefone) : null) +
        el("email", t.email),
    ) +
    (v101 ? el("indDest", "0") : "") + // destinatário = o próprio tomador (só v1.01)
    grupo(
      "serv",
      grupo("locPrest", el("cLocPrestacao", d.servico.codMunicipioPrestacao)) +
        grupo(
          "cServ",
          v101
            ? el("cTribNac", d.servico.codigoTributacaoNacional) + el("cNBS", d.servico.codigoNbs) + el("cAtvSN", d.ibscbs?.cAtvSN ?? null) + el("xDescServ", d.servico.descricao)
            : el("cTribNac", d.servico.codigoTributacaoNacional) + el("xDescServ", d.servico.descricao) + el("cNBS", d.servico.codigoNbs), // v1.00: cNBS depois da descrição
        ),
    ) +
    grupo(
      "valores",
      grupo("vServPrest", el("vServ", vServ)) +
        grupo("vDescCondIncond", el("vDescIncond", descIncond) + el("vDescCond", descCond)) +
        grupo("trib", grupo("tribMun", tribMun) + tributosFederais(vServ, d.valores.retencoes, leiaute, pisCofinsProprio(d.prestador.regime, d.competencia)) + grupo("totTrib", totTrib)),
    ) +
    grupoIbsCbs(d.ibscbs, imovel);

  const xml = `<DPS xmlns="${NS_NFSE}" versao="${leiaute}"><infDPS Id="${esc(idDps)}">${infDps}</infDPS></DPS>`;
  return { xml, idDps };
}
