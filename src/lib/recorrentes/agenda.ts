/**
 * Agenda das notas recorrentes (pedido do José, 04/12/2026). Tudo em horário de Brasília (UTC−3, sem horário
 * de verão desde 2019). A competência da nota é o mês do dia da emissão; dia que não existe no mês (31 em
 * fevereiro, por exemplo) vira o último dia do mês.
 */
const FUSO = "-03:00";

export type Agenda = {
  /** 1 a 31 */
  dia: number;
  /** "HH:MM" ou "HH:MM:SS" */
  hora: string;
  /** primeira competência, AAAA-MM-01 */
  inicio: string;
  /** última competência, AAAA-MM-01 (null = sem fim) */
  fim: string | null;
};

const ultimoDia = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** Somar meses a uma competência AAAA-MM-01. */
export function somarMeses(competencia: string, n: number): string {
  const ano = Number(competencia.slice(0, 4));
  const mes = Number(competencia.slice(5, 7)) - 1 + n;
  const d = new Date(Date.UTC(ano, mes, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/** Competência (AAAA-MM-01) de um instante, no horário de Brasília. */
export function competenciaDe(instante: Date): string {
  const d = new Date(instante.getTime() - 3 * 3600_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/** Instante da emissão de uma competência: dia (ou o último do mês) às hh:mm de Brasília. */
export function momentoDaCompetencia(competencia: string, dia: number, hora: string): Date {
  const ano = Number(competencia.slice(0, 4));
  const mes = Number(competencia.slice(5, 7));
  const d = Math.min(dia, ultimoDia(ano, mes));
  const hhmm = hora.slice(0, 5);
  return new Date(`${competencia.slice(0, 7)}-${String(d).padStart(2, "0")}T${hhmm}:00${FUSO}`);
}

/**
 * Próxima emissão depois de `agora`: a primeira competência a partir do início (e depois da última já
 * emitida) cujo momento ainda não passou. Não recupera meses atrasados (isso se faz com "Emitir agora").
 * Devolve null quando passou do fim.
 */
export function proximaEmissao(a: Agenda, agora: Date, ultimaCompetencia: string | null = null): { competencia: string; em: Date } | null {
  let c = a.inicio;
  const minimo = ultimaCompetencia ? somarMeses(ultimaCompetencia, 1) : null;
  if (minimo && minimo > c) c = minimo;
  const doMes = competenciaDe(agora);
  if (doMes > c) c = doMes;
  for (let i = 0; i < 3; i++) {
    if (a.fim && c > a.fim) return null;
    const em = momentoDaCompetencia(c, a.dia, a.hora);
    if (em.getTime() > agora.getTime()) return { competencia: c, em };
    c = somarMeses(c, 1);
  }
  return null;
}

/** "{mes}" na descrição vira o mês da competência (ex.: "Honorários de {mes}" → "Honorários de 12/2026"). */
export function descricaoDoMes(descricao: string, competencia: string): string {
  const mes = `${competencia.slice(5, 7)}/${competencia.slice(0, 4)}`;
  return descricao.replace(/\{mes\}/gi, mes);
}

/** "dia 10 às 08:00" / "último dia às 08:00" para a tela. */
export function textoAgenda(dia: number, hora: string): string {
  return `${dia === 31 ? "último dia" : `dia ${dia}`} às ${hora.slice(0, 5)}`;
}
