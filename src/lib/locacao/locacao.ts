import { dinheiro, lerValor } from "@/lib/money";
import { el, grupo } from "@/lib/nfse/xml";

/**
 * Nota de aluguel: locação, cessão onerosa e arrendamento de bens imóveis (subitem 99.03, LC 214/2025 arts. 251 a 262).
 * Regras do Anexo VI v1.04.02 da NT 009 (RN DPS_NFS-e):
 * - NBS 1.1002.10.00 (residencial) ou 1.1002.20.00 (não residencial);
 * - cIndOp 02xxxx (E0902) e, com 020101, o grupo de unidade imobiliária (gUnidImob) é obrigatório (E0938);
 * - grupo gLocacao obrigatório (E0937); vServ = pCopropriedade × vTotOper (E0433), o mesmo para os descontos (E0434/E0443);
 * - sem ISS: tribISSQN = 4 para os códigos 99 (E0532);
 * - parcelas fora da base (IPTU, emolumentos, condomínio, redutor social, outras) em gAjusteBCLocImoveis (até 10);
 *   redutor social só no residencial (E0944); "outras" pede descrição (E0949); cada uma ≤ vTotOper (E0966).
 * A Sefin calcula vCalcAjusteBCLocImoveis = soma das parcelas × copropriedade e a base vBC; a tela só mostra a prévia.
 */

export const CODIGOS_LOCACAO = ["990301", "990302", "990303", "990304", "990305"] as const;
export type CodigoLocacao = (typeof CODIGOS_LOCACAO)[number];
export const ROTULO_CODIGO_LOCACAO: Record<CodigoLocacao, string> = {
  "990301": "Locação",
  "990302": "Cessão onerosa",
  "990303": "Arrendamento",
  "990304": "Servidão, cessão de uso ou de espaço",
  "990305": "Permissão de uso ou direito de passagem",
};

export const NBS_RESIDENCIAL = "110021000";
export const NBS_NAO_RESIDENCIAL = "110022000";
/** Locação, cessão onerosa e arrendamento de bens imóveis: redução de 70% das alíquotas (LC 214 art. 261). */
export const CCLASSTRIB_LOCACAO = "200027";
export const CST_LOCACAO = "200";
/** Operação com bem imóvel, na localidade do imóvel (Anexo VII). */
export const CINDOP_LOCACAO = "020101";
/** Redutor social da locação residencial: R$ 600 por imóvel por mês (LC 214 art. 260; corrigido pelo IPCA). */
export const REDUTOR_SOCIAL_PADRAO = "600.00";
export const REDUCAO_ALIQUOTA_LOCACAO = "70";

export function ehLocacao(codigoTributacaoNacional: string | null | undefined): boolean {
  return /^9903\d{2}$/.test(codigoTributacaoNacional ?? "");
}

export function nbsDoImovel(residencial: boolean): string {
  return residencial ? NBS_RESIDENCIAL : NBS_NAO_RESIDENCIAL;
}

/** Tipos de parcela que não entram na base do IBS/CBS (tpAjusteBCLocImoveis). */
export type TipoParcela = "01" | "02" | "03" | "04" | "99";
export const ROTULO_PARCELA: Record<TipoParcela, string> = {
  "01": "IPTU e outros tributos inclusos",
  "02": "Emolumentos inclusos",
  "03": "Condomínio incluso",
  "04": "Redutor social (residencial)",
  "99": "Outras parcelas inclusas",
};
export type Parcela = { tipo: TipoParcela; valor: string; descricao?: string | null };

/** O que a nota guarda em nota.locacao (e o que vai para o XML). */
export type DadosLocacao = {
  imovelId?: string | null;
  apelido?: string | null;
  residencial: boolean;
  codMunicipio: string;
  cib?: string | null;
  inscricaoImobiliaria?: string | null;
  endereco?: { cep: string; logradouro: string; numero: string; complemento?: string | null; bairro?: string | null } | null;
  /** percentual de copropriedade, "100.00" */
  copropriedade: string;
  /** valor total da operação (aluguel + parcelas inclusas), sem a parte do coproprietário */
  valorTotal: string;
  descontoIncondicionado?: string | null;
  descontoCondicionado?: string | null;
  /** data de vencimento original, AAAA-MM-DD */
  vencimento?: string | null;
  parcelas: Parcela[];
};

export class ErroLocacao extends Error {}

const pct = (v: string) => lerValor(v).div(100);

/** vServ = pCopropriedade × vTotOper (E0433). */
export function valorServicoLocacao(l: Pick<DadosLocacao, "copropriedade" | "valorTotal">): string {
  return dinheiro(lerValor(l.valorTotal).mul(pct(l.copropriedade)));
}

/** Desconto da nota = pCopropriedade × desconto total (E0434/E0443). */
export function descontoProporcional(total: string | null | undefined, copropriedade: string): string | null {
  if (!total || lerValor(total).isZero()) return null;
  return dinheiro(lerValor(total).mul(pct(copropriedade)));
}

/** Confere os dados antes de gravar e antes de montar o XML. Devolve a lista de problemas (vazia = ok). */
export function problemasLocacao(l: DadosLocacao): string[] {
  const p: string[] = [];
  if (!/^\d{7}$/.test(l.codMunicipio)) p.push("Informe o município do imóvel.");
  if (l.cib && !/^[0-9A-Za-z]{8}$/.test(l.cib)) p.push("O código CIB tem 8 caracteres (7 + dígito).");
  if (!l.cib && !(l.endereco?.cep && l.endereco.logradouro && l.endereco.numero)) p.push("Informe o código CIB do imóvel ou o endereço completo (CEP, rua e número).");
  if (l.endereco?.cep && !/^\d{8}$/.test(l.endereco.cep)) p.push("CEP do imóvel com 8 números.");
  let copro;
  try {
    copro = lerValor(l.copropriedade);
  } catch {
    copro = null;
  }
  if (!copro || copro.lessThanOrEqualTo(0) || copro.greaterThan(100)) p.push("Copropriedade de 0,01% a 100%.");
  let total;
  try {
    total = lerValor(l.valorTotal);
  } catch {
    total = null;
  }
  if (!total || !total.greaterThan(0)) {
    p.push("Informe o valor total do aluguel.");
    return p;
  }
  if (l.vencimento && !/^\d{4}-\d{2}-\d{2}$/.test(l.vencimento)) p.push("Vencimento em data (dia/mês/ano).");
  if (l.parcelas.length > 10) p.push("No máximo 10 parcelas fora da base.");
  let soma = lerValor(0);
  for (const pa of l.parcelas) {
    const v = lerValor(pa.valor);
    if (v.lessThanOrEqualTo(0)) continue;
    if (v.greaterThan(total)) p.push(`${ROTULO_PARCELA[pa.tipo]} maior que o valor total.`);
    if (pa.tipo === "04" && !l.residencial) p.push("Redutor social só vale para imóvel residencial.");
    if (pa.tipo === "99" && !pa.descricao?.trim()) p.push("Descreva as outras parcelas inclusas.");
    soma = soma.plus(v);
  }
  const desc = l.descontoIncondicionado ? lerValor(l.descontoIncondicionado) : lerValor(0);
  if (soma.plus(desc).greaterThan(total)) p.push("As parcelas fora da base e o desconto passam do valor total.");
  return p;
}

/** Só as parcelas com valor (zeradas não vão para o XML). */
export function parcelasComValor(parcelas: Parcela[]): Parcela[] {
  return parcelas.filter((p) => lerValor(p.valor).greaterThan(0)).map((p) => ({ ...p, valor: dinheiro(p.valor) }));
}

/** Grupo <imovel> do IBSCBS da DPS (TCRTCInfoImovel, leiaute 1.02). */
export function grupoImovel(l: DadosLocacao): string {
  const problemas = problemasLocacao(l);
  if (problemas.length) throw new ErroLocacao(problemas.join(" "));
  const gLocacao = grupo(
    "gLocacao",
    el("pCopropriedade", lerValor(l.copropriedade).toFixed(2)) +
      el("vTotOper", dinheiro(l.valorTotal)) +
      el("vDescIncondTot", l.descontoIncondicionado && lerValor(l.descontoIncondicionado).greaterThan(0) ? dinheiro(l.descontoIncondicionado) : null) +
      el("vDescCondTot", l.descontoCondicionado && lerValor(l.descontoCondicionado).greaterThan(0) ? dinheiro(l.descontoCondicionado) : null) +
      el("dVencOrig", l.vencimento ?? null),
  );
  const local = l.cib
    ? el("cCIB", l.cib.toUpperCase())
    : grupo(
        "end",
        el("CEP", l.endereco!.cep) + el("xLgr", l.endereco!.logradouro) + el("nro", l.endereco!.numero) + el("xCpl", l.endereco!.complemento ?? null) + el("xBairro", l.endereco!.bairro ?? null),
      );
  const ajustes = parcelasComValor(l.parcelas)
    .map((p) => grupo("gAjusteBCLocImoveis", el("tpAjusteBCLocImoveis", p.tipo) + (p.tipo === "99" ? el("xTpAjusteBCLocImoveis", p.descricao?.trim() ?? null) : "") + el("vAjusteBCLocImoveis", p.valor)))
    .join("");
  const unid = grupo("gUnidImob", el("inscImobFisc", l.inscricaoImobiliaria?.trim() || null) + local + ajustes);
  return grupo("imovel", el("cMun", l.codMunicipio) + gLocacao + unid);
}

/**
 * Alíquotas cheias (antes da redução de 70%) por ano da competência, para a prévia na tela (a Sefin calcula de verdade).
 * 2026: ano de teste, CBS 0,9% e IBS 0,1% (LC 214 arts. 343 e 346), sem recolhimento para quem cumpre as obrigações.
 * 2027 e 2028: CBS 10,40% (referência de 10,5% da Resolução do Senado 61/2026, menos 0,1 ponto do art. 347)
 * e IBS 0,05% estadual + 0,05% municipal (art. 344).
 */
export type Aliquotas = { cbs: string; ibsUf: string; ibsMun: string; teste: boolean };
export function aliquotasDoAno(competencia: string): Aliquotas | null {
  const ano = Number(competencia.slice(0, 4));
  if (ano === 2026) return { cbs: "0.90", ibsUf: "0.10", ibsMun: "0.00", teste: true };
  if (ano === 2027 || ano === 2028) return { cbs: "10.40", ibsUf: "0.05", ibsMun: "0.05", teste: false };
  return null;
}

export type PreviaLocacao = {
  valorServico: string;
  desconto: string;
  parcelas: string;
  /** PIS/COFINS próprios que saem da base em 2026 (Regime Normal) */
  pisCofins: string;
  base: string;
  aliquotas: (Aliquotas & { cbsEfetiva: string; ibsUfEfetiva: string; ibsMunEfetiva: string }) | null;
  cbs: string | null;
  ibs: string | null;
};

/**
 * Prévia da base e do IBS/CBS (Anexo VI, regra do vBC para 99.03):
 * vBC = vServ − vDescIncond − (soma das parcelas × copropriedade) − vPIS − vCOFINS (só até 2026).
 * Alíquota efetiva = alíquota × (1 − 70%).
 */
export function previaLocacao(l: DadosLocacao, competencia: string, pisCofinsPct?: { pis: string; cofins: string } | null): PreviaLocacao {
  const vServ = lerValor(valorServicoLocacao(l));
  const desc = lerValor(descontoProporcional(l.descontoIncondicionado, l.copropriedade) ?? "0");
  const soma = parcelasComValor(l.parcelas).reduce((a, p) => a.plus(lerValor(p.valor)), lerValor(0));
  const parcelas = lerValor(dinheiro(soma.mul(pct(l.copropriedade))));
  const ano = Number(competencia.slice(0, 4));
  const pisCofins = ano <= 2026 && pisCofinsPct ? lerValor(dinheiro(vServ.mul(lerValor(pisCofinsPct.pis).plus(lerValor(pisCofinsPct.cofins))).div(100))) : lerValor(0);
  let base = vServ.minus(desc).minus(parcelas).minus(pisCofins);
  if (base.lessThan(0)) base = lerValor(0);
  const a = aliquotasDoAno(competencia);
  const fator = lerValor(1).minus(pct(REDUCAO_ALIQUOTA_LOCACAO));
  const ef = a
    ? { ...a, cbsEfetiva: lerValor(a.cbs).mul(fator).toFixed(4), ibsUfEfetiva: lerValor(a.ibsUf).mul(fator).toFixed(4), ibsMunEfetiva: lerValor(a.ibsMun).mul(fator).toFixed(4) }
    : null;
  return {
    valorServico: dinheiro(vServ),
    desconto: dinheiro(desc),
    parcelas: dinheiro(parcelas),
    pisCofins: dinheiro(pisCofins),
    base: dinheiro(base),
    aliquotas: ef,
    cbs: ef ? dinheiro(base.mul(lerValor(ef.cbsEfetiva)).div(100)) : null,
    ibs: ef ? dinheiro(base.mul(lerValor(ef.ibsUfEfetiva).plus(lerValor(ef.ibsMunEfetiva))).div(100)) : null,
  };
}

/** "1.234,56" / "" do formulário → "1234.56" ou null. */
export function valorDoForm(v: FormDataEntryValue | null | undefined): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return dinheiro(s);
}

/** Parcelas a partir dos campos do formulário (iptu, emolumentos, condominio, redutor_social, outras_valor/outras_descricao). */
export function parcelasDoForm(f: { iptu?: string | null; emolumentos?: string | null; condominio?: string | null; redutorSocial?: string | null; outrasValor?: string | null; outrasDescricao?: string | null }): Parcela[] {
  const out: Parcela[] = [];
  if (f.iptu) out.push({ tipo: "01", valor: f.iptu });
  if (f.emolumentos) out.push({ tipo: "02", valor: f.emolumentos });
  if (f.condominio) out.push({ tipo: "03", valor: f.condominio });
  if (f.redutorSocial) out.push({ tipo: "04", valor: f.redutorSocial });
  if (f.outrasValor) out.push({ tipo: "99", valor: f.outrasValor, descricao: f.outrasDescricao ?? null });
  return parcelasComValor(out);
}

/** Valor de uma parcela pelo tipo (para preencher a tela de novo a partir de nota.locacao). */
export function valorDaParcela(parcelas: Parcela[] | null | undefined, tipo: TipoParcela): string {
  return parcelas?.find((p) => p.tipo === tipo)?.valor ?? "";
}

/** Descrição padrão da nota de aluguel. */
export function descricaoPadrao(codigo: string, apelido: string, competencia: string): string {
  const [ano, mes] = competencia.split("-");
  const rot = ROTULO_CODIGO_LOCACAO[codigo as CodigoLocacao] ?? "Locação";
  return `${rot} do imóvel ${apelido}, referente a ${mes}/${ano}.`;
}
