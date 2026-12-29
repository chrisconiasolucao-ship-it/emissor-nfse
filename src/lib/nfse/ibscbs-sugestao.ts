/** Sem dependências: usado também na tela (componente de cliente). */
export const unico = (v: string[]) => {
  const u = [...new Set(v)];
  return u.length === 1 ? u[0]! : null;
};

/** Sugestão para a tela do serviço: só preenche quando a correlação oficial tem uma única opção. */
export function sugerirIbsCbs(correlacao: { indOp: string; cClassTrib: string }[]): { cClassTrib: string | null; cIndOp: string | null } {
  const cClassTrib = unico(correlacao.map((c) => c.cClassTrib));
  const cIndOp = cClassTrib ? unico(correlacao.filter((c) => c.cClassTrib === cClassTrib).map((c) => c.indOp)) : null;
  return { cClassTrib, cIndOp };
}

/** Classificação e indicador escolhidos na própria nota ou no agendamento (0047); vazio = vale o cadastro do serviço. */
export type EscolhaIbsCbs = { cclasstrib: string | null; cind_op: string | null };

/** Código de 6 números ou null. */
export const codigo6 = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return /^\d{6}$/.test(t) ? t : null;
};

/** Escolha gravada numa nota ou agendamento, para copiar (repetir, agendar, gerar a do mês). Sem escolha, não cita as colunas. */
export function copiarIbsCbs(l: { cclasstrib?: unknown; cind_op?: unknown }): Partial<EscolhaIbsCbs> {
  const cclasstrib = codigo6(l.cclasstrib);
  const cind_op = codigo6(l.cind_op);
  return cclasstrib || cind_op ? { cclasstrib, cind_op } : {};
}
