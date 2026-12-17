/**
 * Regimes da empresa. Simples Nacional (ME/EPP) e MEI desde a 1ª versão; Regime Normal (Lucro Presumido e
 * Lucro Real, CRT 3 da NF-e) desde 17/12/2026, já com IBS/CBS na nota (pedido do José).
 * Na DPS: opSimpNac 1 = não optante, 2 = MEI, 3 = ME/EPP (mesma regra da coluna gerada empresa.op_simp_nac).
 */
export const REGIMES = ["ME", "EPP", "MEI", "LUCRO_PRESUMIDO", "LUCRO_REAL"] as const;
export type Regime = (typeof REGIMES)[number];
export type RegimeGeral = Extract<Regime, "LUCRO_PRESUMIDO" | "LUCRO_REAL">;

/** Texto curto para listas e cabeçalhos ("CNPJ … · Lucro Presumido"). */
export const ROTULO_REGIME: Record<Regime, string> = {
  ME: "ME",
  EPP: "EPP",
  MEI: "MEI",
  LUCRO_PRESUMIDO: "Lucro Presumido",
  LUCRO_REAL: "Lucro Real",
};

/** Opções do campo Regime nos cadastros, na ordem da tela. */
export const OPCOES_REGIME: { valor: Regime; rotulo: string }[] = [
  { valor: "ME", rotulo: "Simples Nacional — ME" },
  { valor: "EPP", rotulo: "Simples Nacional — EPP" },
  { valor: "MEI", rotulo: "MEI" },
  { valor: "LUCRO_PRESUMIDO", rotulo: "Regime Normal — Lucro Presumido" },
  { valor: "LUCRO_REAL", rotulo: "Regime Normal — Lucro Real" },
];

export function rotuloRegime(r: string | null | undefined): string {
  return r && r in ROTULO_REGIME ? ROTULO_REGIME[r as Regime] : String(r ?? "");
}

export function ehRegimeGeral(r: string | null | undefined): r is RegimeGeral {
  return r === "LUCRO_PRESUMIDO" || r === "LUCRO_REAL";
}

export function opSimpNacDoRegime(r: string | null | undefined): 1 | 2 | 3 {
  return r === "MEI" ? 2 : r === "ME" || r === "EPP" ? 3 : 1;
}

/**
 * PIS/COFINS de apuração própria (informativo na DPS, grupo piscofins). Presumido: cumulativo (Lei 9.718);
 * Real: não cumulativo (Leis 10.637 e 10.833). CST 01 = operação tributável com alíquota básica.
 */
export const PIS_COFINS_PROPRIO: Record<RegimeGeral, { cst: string; pis: string; cofins: string }> = {
  LUCRO_PRESUMIDO: { cst: "01", pis: "0.65", cofins: "3.00" },
  LUCRO_REAL: { cst: "01", pis: "1.65", cofins: "7.60" },
};

/** A CBS substitui o PIS e a COFINS a partir de 2027 (LC 214/2025): o grupo de apuração própria sai até a competência 12/2026. */
export const ULTIMA_COMPETENCIA_PIS_COFINS = "2026-12";

/** PIS/COFINS próprios da nota, ou null (Simples/MEI, ou competência de 2027 em diante). */
export function pisCofinsProprio(regime: string | null | undefined, competencia: string): { cst: string; pis: string; cofins: string } | null {
  if (!ehRegimeGeral(regime)) return null;
  if (competencia.slice(0, 7) > ULTIMA_COMPETENCIA_PIS_COFINS) return null;
  return PIS_COFINS_PROPRIO[regime];
}
