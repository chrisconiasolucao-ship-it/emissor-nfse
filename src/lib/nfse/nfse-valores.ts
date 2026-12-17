import { XMLParser } from "fast-xml-parser";
import { dinheiro, lerValor } from "@/lib/money";

/**
 * Leitura dos tributos de uma NFS-e (XML do ADN, XML enviado ou XML autorizado deste sistema) e dos eventos
 * que o ADN distribui junto (cancelamento, substituição...). Serve aos relatórios: ISS, retido ou não,
 * retenções federais e se a nota foi cancelada ou substituída.
 */

type No = Record<string, unknown>;
const no = (x: unknown): No => (x && typeof x === "object" && !Array.isArray(x) ? (x as No) : {});
const txt = (x: unknown): string | null => (x == null || typeof x === "object" || String(x).trim() === "" ? null : String(x).trim());
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false, trimValues: true });

const valor = (x: unknown): string | null => {
  const t = txt(x);
  if (!t) return null;
  try {
    return dinheiro(t);
  } catch {
    return null;
  }
};
const positivoOuNull = (v: string | null) => (v && lerValor(v).greaterThan(0) ? v : null);

export type ValoresNfse = {
  chave_acesso: string | null;
  emitida_em: string | null;
  cod_municipio: string | null;
  valor_servico: string | null;
  base_calculo: string | null;
  aliquota: string | null;
  valor_iss: string | null;
  iss_retido: boolean;
  ret_inss: string | null;
  ret_irrf: string | null;
  ret_csll: string | null;
  ret_pis: string | null;
  ret_cofins: string | null;
  total_retido: string | null;
  valor_liquido: string | null;
  chave_substituida: string | null;
  /** CBS e IBS apurados na NFS-e (grupo IBSCBS; no Simples, gTribSN). null quando a nota não traz. */
  valor_cbs: string | null;
  valor_ibs: string | null;
};

/** tpRetPisCofins: quais códigos dizem que o PIS / a COFINS foram retidos (v1.00 usa 1; v1.01 usa 3 a 9). */
const PIS_RETIDO = new Set(["1", "3", "4", "5", "9"]);
const COFINS_RETIDO = new Set(["1", "3", "4", "6", "7"]);

export function lerValoresNfse(xml: string): ValoresNfse {
  const raiz = no(parser.parse(xml));
  const inf = no(no(raiz.NFSe).infNFSe);
  const infDps = no(no(inf.DPS).infDPS);
  if (Object.keys(inf).length === 0 || Object.keys(infDps).length === 0) throw new Error("XML não é uma NFS-e do padrão nacional");
  const valoresNfse = no(inf.valores);
  const valoresDps = no(infDps.valores);
  const trib = no(valoresDps.trib);
  const tribMun = no(trib.tribMun);
  const tribFed = no(trib.tribFed);
  const piscofins = no(tribFed.piscofins);
  const tpRetPC = txt(piscofins.tpRetPisCofins) ?? "";
  const tpRetIss = txt(tribMun.tpRetISSQN);
  const id = txt(inf["@Id"]);
  const totCIBS = no(no(inf.IBSCBS).totCIBS);
  const gTribSN = no(totCIBS.gTribSN);
  const sn = Object.keys(gTribSN).length > 0;
  return {
    chave_acesso: id ? id.replace(/^NFS/, "") : null,
    emitida_em: txt(infDps.dhEmi) ?? txt(inf.dhProc),
    cod_municipio: txt(inf.cLocIncid) ?? txt(no(no(infDps.serv).locPrest).cLocPrestacao),
    valor_servico: valor(no(valoresDps.vServPrest).vServ),
    base_calculo: valor(valoresNfse.vBC),
    aliquota: txt(valoresNfse.pAliqAplic) ?? txt(tribMun.pAliq),
    valor_iss: valor(valoresNfse.vISSQN),
    iss_retido: tpRetIss === "2" || tpRetIss === "3",
    ret_inss: positivoOuNull(valor(tribFed.vRetCP)),
    ret_irrf: positivoOuNull(valor(tribFed.vRetIRRF)),
    ret_csll: positivoOuNull(valor(tribFed.vRetCSLL)),
    ret_pis: PIS_RETIDO.has(tpRetPC) ? positivoOuNull(valor(piscofins.vPis)) : null,
    ret_cofins: COFINS_RETIDO.has(tpRetPC) ? positivoOuNull(valor(piscofins.vCofins)) : null,
    total_retido: valor(valoresNfse.vTotalRet),
    valor_liquido: valor(valoresNfse.vLiq),
    chave_substituida: txt(no(infDps.subst).chSubstda),
    valor_cbs: valor(sn ? gTribSN.vCBSSN : no(totCIBS.gCBS).vCBS),
    valor_ibs: valor(sn ? gTribSN.vIBSSN : no(totCIBS.gIBS).vIBSTot),
  };
}

/** Efeito de cada evento na nota: cancelamento (pelo emitente, deferido em análise fiscal ou de ofício) ou substituição. */
const EFEITO: Record<string, "cancelada" | "substituida"> = {
  "101101": "cancelada", // cancelamento de NFS-e
  "105102": "substituida", // cancelamento por substituição
  "105104": "cancelada", // cancelamento deferido por análise fiscal
  "305101": "cancelada", // cancelamento de ofício
};

export type EventoNfse = {
  chave_nfse: string;
  codigo: string;
  efeito: "cancelada" | "substituida" | "nenhum";
  chave_substituta: string | null;
  ocorrido_em: string | null;
};

function acharNo(x: unknown, nome: string, prof = 0): No | null {
  if (!x || typeof x !== "object" || prof > 8) return null;
  if (Array.isArray(x)) {
    for (const i of x) {
      const r = acharNo(i, nome, prof + 1);
      if (r) return r;
    }
    return null;
  }
  const o = x as No;
  if (nome in o) return no(o[nome]);
  for (const v of Object.values(o)) {
    const r = acharNo(v, nome, prof + 1);
    if (r) return r;
  }
  return null;
}

/** Lê um evento de NFS-e (XML <evento> do ADN ou <pedRegEvento>). null se o XML não é um evento. */
export function lerEventoNfse(xml: string): EventoNfse | null {
  let raiz: No;
  try {
    raiz = no(parser.parse(xml));
  } catch {
    return null;
  }
  const ped = acharNo(raiz, "infPedReg");
  if (!ped) return null;
  const chave = txt(ped.chNFSe);
  const tag = Object.keys(ped).find((k) => /^e\d{6}$/.test(k));
  if (!chave || !tag) return null;
  const codigo = tag.slice(1);
  const grupo = no(ped[tag]);
  const infEvento = acharNo(raiz, "infEvento");
  return {
    chave_nfse: chave,
    codigo,
    efeito: EFEITO[codigo] ?? "nenhum",
    chave_substituta: txt(grupo.chSubstituta),
    ocorrido_em: txt(infEvento?.dhProc) ?? txt(ped.dhEvento),
  };
}
