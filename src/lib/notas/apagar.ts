import { competenciaDe } from "@/lib/recorrentes/agenda";

/** O que é preciso saber da nota para decidir se ela pode ser apagada. */
export type NotaParaApagar = {
  situacao: string;
  codigo_rejeicao?: string | null;
  competencia?: string | null;
  recorrencia?: { ativa: boolean; proxima_em: string | null } | null;
};

/** Rejeições em que a Receita pode ter a nota, apesar de ela aparecer aqui como rejeitada. */
const TALVEZ_NA_RECEITA: Record<string, string> = {
  INDISPONIVEL: "a Receita não respondeu e pode ter recebido a nota. Clique em Corrigir e emita de novo: o sistema confere antes e não duplica",
  DPS_DIVERGENTE: "a Receita já tem uma nota com este número. Confira no portal da NFS-e",
};

/** A lista mostra o botão Apagar nesta nota? */
export const apagavel = (n: Pick<NotaParaApagar, "situacao" | "codigo_rejeicao">) =>
  n.situacao === "rascunho" || (n.situacao === "rejeitada" && !TALVEZ_NA_RECEITA[n.codigo_rejeicao ?? ""]);

/**
 * Por que a nota não pode ser apagada; null = pode. Só some o que nunca foi emitido: rascunho e rejeitada
 * (pedido do José, 29/12/2026).
 */
export function impedimentoApagar(n: NotaParaApagar): string | null {
  if (n.situacao !== "rascunho" && n.situacao !== "rejeitada") return "só rascunho e nota rejeitada podem ser apagados";
  if (!apagavel(n)) return TALVEZ_NA_RECEITA[n.codigo_rejeicao!]!;
  // na hora marcada o agendamento criaria a nota de novo
  const r = n.recorrencia;
  if (r?.ativa && r.proxima_em && n.competencia && competenciaDe(new Date(r.proxima_em)) === n.competencia) {
    return "está agendada para este mês. Pause o agendamento em Agendar notas antes de apagar";
  }
  return null;
}
