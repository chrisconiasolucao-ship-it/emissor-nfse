import Decimal from "decimal.js";
import { lerValor, type Valor } from "@/lib/money";
import { apurar, rbt12Proporcional, type AnexoAtividade, type Receita, type ResultadoApuracao } from "./calculo";

/**
 * Monta a apuração de um mês a partir das notas emitidas e do histórico (das_historico).
 * Sem acesso ao banco: a página lê as linhas e chama estas funções, que os testes cobrem.
 */

/** cAtvSN (tabela atividade_simples, 0019) → anexo. 90 = não tributável (fica fora). */
export function anexoDoCAtv(codigo: string | null): AnexoAtividade | "fora" | null {
  switch (codigo) {
    case "07": case "08": case "10": case "11": case "12": return "III";
    case "09": return "V_fator_r";
    case "13": case "14": return "IV";
    case "90": return "fora";
    default: return null;
  }
}

/** "AAAA-MM-01" de n meses antes (n = 1 ⇒ mês anterior). */
export function mesAntes(competencia: string, n: number): string {
  const [a, m] = competencia.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(a, m - 1 - n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/** Os 12 meses anteriores à competência, do mais antigo ao mais novo (base do RBT12 e do fator R). */
export function dozeMeses(competencia: string): string[] {
  return Array.from({ length: 12 }, (_, i) => mesAntes(competencia, 12 - i));
}

export type NotaDoMes = { valor_servico: number | string; iss_retido: boolean; cativ_sn: string | null };
export type MesHistorico = { competencia: string; receita: number | string; folha: number | string | null };

export type Apuracao = ResultadoApuracao & {
  competencia: string;
  receitaDoMes: Valor;
  rbt12Origem: "doze_meses" | "proporcional";
  mesesSemDado: string[];
  folhaCompleta: boolean;
};

/**
 * Receitas do mês agrupadas por anexo e ISS retido. issFixo: sociedade de profissionais (ISS em valor fixo
 * pago ao município, fora do DAS), tratado como ISS retido no cálculo.
 */
export function receitasDasNotas(notas: readonly NotaDoMes[], cativEmpresa: string | null, issFixo: boolean): { receitas: Receita[]; avisos: string[] } {
  const grupos = new Map<string, { anexo: AnexoAtividade; issRetido: boolean; valor: Decimal }>();
  const avisos: string[] = [];
  let semAtividade = 0;
  for (const n of notas) {
    let anexo = anexoDoCAtv(n.cativ_sn ?? cativEmpresa);
    if (anexo === "fora") continue;
    if (anexo === null) { anexo = "III"; semAtividade++; }
    const issRetido = n.iss_retido || issFixo;
    const chave = `${anexo}|${issRetido}`;
    const g = grupos.get(chave) ?? { anexo, issRetido, valor: new Decimal(0) };
    g.valor = g.valor.plus(lerValor(String(n.valor_servico)));
    grupos.set(chave, g);
  }
  if (semAtividade > 0) avisos.push(`${semAtividade} ${semAtividade === 1 ? "nota sem" : "notas sem"} atividade do Simples (cAtvSN) no serviço nem na empresa: calculadas no Anexo III. Preencha a atividade no cadastro.`);
  const receitas = [...grupos.values()].map((g) => ({
    anexo: g.anexo,
    issRetido: g.issRetido,
    valor: g.valor.toFixed(2),
    descricao: `Anexo ${g.anexo === "V_fator_r" ? "III ou V (fator R)" : g.anexo}${g.issRetido ? (issFixo ? ", ISS fixo" : ", ISS retido") : ""}`,
  }));
  return { receitas, avisos };
}

/** RBT12 e fator R a partir do histórico, com o proporcional de quem começou há menos de 12 meses. */
export function montarApuracao(p: {
  competencia: string;
  notas: readonly NotaDoMes[];
  historico: readonly MesHistorico[];
  cativEmpresa: string | null;
  issFixo: boolean;
  inicioAtividade: string | null;
}): Apuracao {
  const meses = dozeMeses(p.competencia);
  const doMes = (c: string) => p.historico.find((h) => h.competencia === c);
  const { receitas, avisos } = receitasDasNotas(p.notas, p.cativEmpresa, p.issFixo);
  const receitaDoMes = receitas.reduce((a, r) => a.plus(r.valor), new Decimal(0)).toFixed(2);
  const inicio = p.inicioAtividade ? `${p.inicioAtividade.slice(0, 7)}-01` : null;
  const ativos = inicio ? meses.filter((c) => c >= inicio) : meses;
  const proporcional = inicio !== null && ativos.length < 12;
  const mesesSemDado = ativos.filter((c) => !doMes(c));
  const valores = ativos.map((c) => String(doMes(c)?.receita ?? "0"));
  const rbt12 = proporcional
    ? rbt12Proporcional(valores, receitaDoMes)
    : valores.reduce((a, v) => a.plus(lerValor(v)), new Decimal(0)).toFixed(2);
  const folhas = ativos.map((c) => doMes(c)?.folha);
  const folhaCompleta = ativos.length > 0 && folhas.every((f) => f !== null && f !== undefined);
  const folhaSoma = folhas.reduce<Decimal>((a, f) => a.plus(lerValor(String(f ?? "0"))), new Decimal(0));
  // fator R proporcional: folha média × 12 contra o RBT12 proporcional
  const folha12 = !folhaCompleta ? null : proporcional && ativos.length > 0 ? folhaSoma.div(ativos.length).mul(12).toFixed(2) : folhaSoma.toFixed(2);
  const r = apurar({ rbt12, folha12, receitas });
  const extras: string[] = [];
  if (mesesSemDado.length > 0) extras.push(`${mesesSemDado.length} ${mesesSemDado.length === 1 ? "mês" : "meses"} sem receita no histórico: o RBT12 pode estar abaixo do real.`);
  return {
    ...r,
    avisos: [...avisos, ...extras, ...r.avisos],
    competencia: p.competencia,
    receitaDoMes,
    rbt12Origem: proporcional ? "proporcional" : "doze_meses",
    mesesSemDado,
    folhaCompleta,
  };
}
