import Decimal from "decimal.js";
import { anexoDoCAtv } from "./apuracao";

/** Linha de das_aliquota (0032) do mês da nota. */
export type AliquotaGuardada = { anexo: string; aliquota: number | string };

/**
 * Alíquota do Simples da nota (pTotTribSN, 2 casas) a partir do que o TEU DAS guardou para o mês: a do anexo da
 * atividade (cAtvSN do serviço, senão da empresa); sem anexo conhecido e uma linha só, ela. Senão, null (a nota usa a
 * do cadastro da empresa).
 */
export function aliquotaDaNota(linhas: readonly AliquotaGuardada[], cativ: string | null): string | null {
  if (linhas.length === 0) return null;
  const anexo = anexoDoCAtv(cativ);
  const doAnexo = anexo && anexo !== "fora" ? linhas.find((l) => l.anexo === anexo) : undefined;
  const escolhida = doAnexo ?? (linhas.length === 1 && (anexo === null) ? linhas[0] : undefined);
  if (!escolhida) return null;
  return new Decimal(String(escolhida.aliquota)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}
