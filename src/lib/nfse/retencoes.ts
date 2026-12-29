import { dinheiro, iss, lerValor, somar, subtrair, type Valor } from "@/lib/money";

/**
 * Retenções da nota (pedido do José, 27/11/2026): percentuais sobre o valor do serviço.
 * O valor de cada retenção é base × % ÷ 100, half-up na 2ª casa (AT-030), o mesmo cálculo
 * na tela, no banco e na DPS.
 */
export const TRIBUTOS_RETIDOS = ["inss", "irrf", "csll", "pis", "cofins"] as const;
export type TributoRetido = (typeof TRIBUTOS_RETIDOS)[number];
export type PercentuaisRetencao = Partial<Record<TributoRetido, string | null>>;
export type ValoresRetencao = Record<TributoRetido, Valor>;

export const ROTULO_RETENCAO: Record<TributoRetido, string> = {
  inss: "INSS",
  irrf: "IRRF",
  csll: "CSLL",
  pis: "PIS",
  cofins: "COFINS",
};

/** Percentual de exemplo mostrado na tela (não é preenchido sozinho). */
export const EXEMPLO_RETENCAO: Record<TributoRetido, string> = {
  inss: "11,00",
  irrf: "1,50",
  csll: "1,00",
  pis: "0,65",
  cofins: "3,00",
};

/** "" / null → null; senão percentual com até 2 casas, maior que 0 e menor que 100, em "1.50". */
export function lerPercentual(entrada: string | number | null | undefined): string | null {
  if (entrada === null || entrada === undefined) return null;
  const s = typeof entrada === "number" ? String(entrada) : entrada.trim().replace("%", "");
  if (s === "" || s === "0" || s === "0,00" || s === "0.00") return null;
  const v = lerValor(s);
  if (v.lessThanOrEqualTo(0) || v.greaterThanOrEqualTo(100) || v.decimalPlaces() > 2) {
    throw new Error("percentual de retenção precisa ser maior que 0, menor que 100 e ter até 2 casas");
  }
  return lerValor(s).toFixed(2);
}

export function valoresRetencao(valorServico: string, pct: PercentuaisRetencao): ValoresRetencao {
  const r = {} as ValoresRetencao;
  for (const t of TRIBUTOS_RETIDOS) r[t] = pct[t] ? iss(valorServico, pct[t]!) : "0.00";
  return r;
}

export type CalculoNota = {
  /** valor do serviço − desconto incondicionado: base do ISS e das retenções */
  base: Valor;
  retencoes: ValoresRetencao;
  valorIssRetido: Valor | null;
  totalRetido: Valor;
  valorLiquido: Valor;
};

/** Descontos da nota (vDescIncond e vDescCond da DPS), em reais. */
export type DescontosNota = { incondicionado?: string | null; condicionado?: string | null };

/**
 * Valor líquido = serviço − desconto incondicionado − desconto condicionado − ISS retido − retenções federais
 * (vLiq do padrão nacional). O desconto incondicionado reduz a base do ISS e das retenções; o condicionado
 * não. Recusa desconto maior que o serviço e líquido negativo.
 */
export function calcularNota(args: { valorServico: string; issRetido: boolean; aliquotaIss?: string | null; pct: PercentuaisRetencao; descontos?: DescontosNota | null }): CalculoNota {
  const descIncond = args.descontos?.incondicionado || "0";
  const descCond = args.descontos?.condicionado || "0";
  if (lerValor(descIncond).lessThan(0) || lerValor(descCond).lessThan(0)) throw new Error("desconto não pode ser negativo");
  const base = subtrair(args.valorServico, descIncond);
  if (!lerValor(base).greaterThan(0)) throw new Error("o desconto incondicionado precisa ser menor que o valor do serviço");
  const retencoes = valoresRetencao(base, args.pct);
  const valorIssRetido = args.issRetido && args.aliquotaIss ? iss(base, args.aliquotaIss) : null;
  const partes = [...TRIBUTOS_RETIDOS.map((t) => retencoes[t]), valorIssRetido ?? "0"];
  const totalRetido = somar(...partes);
  const valorLiquido = subtrair(args.valorServico, descIncond, descCond, ...partes);
  if (lerValor(valorLiquido).lessThan(0)) throw new Error("descontos e retenções somam mais que o valor do serviço");
  return { base, retencoes, valorIssRetido, totalRetido, valorLiquido };
}

/**
 * tpRetPisCofins da DPS v1.01 a partir do que foi retido:
 * 0 nada retido · 3 PIS/COFINS/CSLL · 4 PIS/COFINS sem CSLL · 5 só PIS · 6 só COFINS ·
 * 7 COFINS/CSLL · 8 só CSLL · 9 PIS/CSLL.
 */
export function tipoRetPisCofins(pis: boolean, cofins: boolean, csll: boolean): string {
  if (pis && cofins && csll) return "3";
  if (pis && cofins) return "4";
  if (pis && csll) return "9";
  if (cofins && csll) return "7";
  if (pis) return "5";
  if (cofins) return "6";
  if (csll) return "8";
  return "0";
}

/** Quais contribuições cada tpRetPisCofins diz que foram retidas (1 só existe com o sentido antigo, da v1.00). */
const PIS_RETIDO = new Set(["1", "3", "4", "5", "9"]);
const COFINS_RETIDO = new Set(["1", "3", "4", "6", "7"]);
const CSLL_RETIDA = new Set(["3", "7", "8", "9"]);
/** Percentuais legais de retenção (Lei 10.833/2003, art. 31), usados só para repartir a soma. */
const PESO = { pis: "0.65", cofins: "3", csll: "1" } as const;

/**
 * PIS, COFINS e CSLL retidos numa NFS-e. Desde a v1.01 (NT 007) o vRetCSLL traz a SOMA das contribuições retidas e
 * vPis/vCofins são só o débito próprio; aqui a soma é repartida pelos percentuais legais (o total é sempre exato).
 * Notas na forma antiga (v1.00, ou vRetCSLL só com a CSLL, até ~1%) seguem lidas com PIS/COFINS em vPis/vCofins.
 */
export function contribuicoesRetidas(a: { tpRet: string | null; vPis: string | null; vCofins: string | null; vRetCSLL: string | null; base: string | null }): {
  pis: string | null;
  cofins: string | null;
  csll: string | null;
} {
  const tp = a.tpRet ?? "";
  const pos = (v: string | null) => (v && lerValor(v).greaterThan(0) ? dinheiro(v) : null);
  const total = pos(a.vRetCSLL);
  const pis = PIS_RETIDO.has(tp), cofins = COFINS_RETIDO.has(tp), csll = CSLL_RETIDA.has(tp);
  const soCsll = csll && total !== null && a.base !== null && lerValor(total).lessThanOrEqualTo(lerValor(a.base).times("0.012"));
  if (total === null || tp === "1" || !(pis || cofins) || soCsll) {
    return { pis: pis ? pos(a.vPis) : null, cofins: cofins ? pos(a.vCofins) : null, csll: total };
  }
  const retidos = (["pis", "cofins", "csll"] as const).filter((t) => ({ pis, cofins, csll })[t]);
  const pesos = retidos.reduce((s, t) => s.plus(PESO[t]), lerValor("0"));
  const r: { pis: string | null; cofins: string | null; csll: string | null } = { pis: null, cofins: null, csll: null };
  let resto: Valor = total;
  retidos.forEach((t, i) => {
    const parte = i === retidos.length - 1 ? resto : dinheiro(lerValor(total).times(PESO[t]).dividedBy(pesos).toFixed(2));
    r[t] = parte;
    resto = subtrair(resto, parte);
  });
  return r;
}

export function temRetencaoFederal(pct: PercentuaisRetencao): boolean {
  return TRIBUTOS_RETIDOS.some((t) => Boolean(pct[t]));
}

/**
 * Colunas da nota (percentuais, valores retidos, ISS retido e líquido) a partir dos dados digitados.
 * Com `descontos`, grava também desconto_incondicionado e desconto_condicionado (SQL 0042).
 */
export function camposFiscaisNota(args: { valorServico: string; issRetido: boolean; aliquotaIss?: string | null; pct: PercentuaisRetencao; descontos?: DescontosNota | null }) {
  const c = calcularNota(args);
  const linha: Record<string, string | null> = { valor_iss: c.valorIssRetido, valor_liquido: c.valorLiquido };
  if (args.descontos) {
    linha.desconto_incondicionado = dinheiro(args.descontos.incondicionado || "0");
    linha.desconto_condicionado = dinheiro(args.descontos.condicionado || "0");
  }
  for (const t of TRIBUTOS_RETIDOS) {
    linha[`pct_ret_${t}`] = args.pct[t] ?? null;
    linha[`valor_ret_${t}`] = c.retencoes[t];
  }
  return linha;
}

/** Lê pct_ret_* de uma linha do banco (serviço ou nota). */
export function percentuaisDaLinha(l: Record<string, unknown> | null | undefined): PercentuaisRetencao {
  const r: PercentuaisRetencao = {};
  for (const t of TRIBUTOS_RETIDOS) {
    const v = l?.[`pct_ret_${t}`];
    r[t] = v === null || v === undefined || v === "" ? null : lerPercentual(String(v));
  }
  return r;
}

/** Desconto do banco para o campo da tela: 0 / vazio → "", senão "12,50". */
export function descontoTela(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  const x = dinheiro(String(v));
  return lerValor(x).greaterThan(0) ? x.replace(".", ",") : "";
}
