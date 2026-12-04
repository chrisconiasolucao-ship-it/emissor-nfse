/** Situação do agendamento em cores (pedido do José, 04/12/2026): verde em dia, amarelo atenção, vermelho erro, cinza pausado. */

export type Cor = "verde" | "amarelo" | "vermelho" | "cinza";

export const ROTULO_NOTA: Record<string, string> = { rascunho: "Rascunho", na_fila: "Na fila", enviando: "Enviando", autorizada: "Autorizada", rejeitada: "Rejeitada", cancelada: "Cancelada", substituida: "Substituída" };
const mes = (c: string | null) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : "—");

export type AgendamentoBase = {
  ativa: boolean;
  proxima_em: string | null;
  ultimo_erro: string | null;
  enviar_email: boolean;
  tomador: { email?: string | null } | null;
};
export type UltimaNota = { situacao: string; competencia: string | null; motivo_rejeicao: string | null };

export function situacaoAgendamento(r: AgendamentoBase, ult: UltimaNota | undefined) {
  const encerrada = r.ativa && !r.proxima_em;
  const base = { encerrada };
  if (!r.ativa) return { ...base, cor: "cinza" as Cor, rotulo: "Pausado", detalhe: ult ? `última: ${mes(ult.competencia)}` : null };
  if (r.ultimo_erro) return { ...base, cor: "vermelho" as Cor, rotulo: "Com erro", detalhe: r.ultimo_erro };
  if (ult?.situacao === "rejeitada") return { ...base, cor: "vermelho" as Cor, rotulo: "Com erro", detalhe: `${mes(ult.competencia)} rejeitada: ${ult.motivo_rejeicao ?? "veja a nota"}` };
  if (encerrada) return { ...base, cor: "cinza" as Cor, rotulo: "Encerrado", detalhe: ult ? `última: ${mes(ult.competencia)}` : null };
  if (ult && ["na_fila", "enviando"].includes(ult.situacao)) return { ...base, cor: "amarelo" as Cor, rotulo: "Atenção", detalhe: `${mes(ult.competencia)} na fila da Receita` };
  if (ult?.situacao === "rascunho") return { ...base, cor: "amarelo" as Cor, rotulo: "Atenção", detalhe: `${mes(ult.competencia)} aguardando o horário` };
  if (r.enviar_email && !r.tomador?.email) return { ...base, cor: "amarelo" as Cor, rotulo: "Atenção", detalhe: "cliente sem e-mail no cadastro" };
  return { ...base, cor: "verde" as Cor, rotulo: "Em dia", detalhe: ult ? `${mes(ult.competencia)} ${(ROTULO_NOTA[ult.situacao] ?? ult.situacao).toLowerCase()}` : "aguardando a 1ª nota" };
}
