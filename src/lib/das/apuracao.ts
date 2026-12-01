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

/**
 * Nota do mês para o DAS. estabelecimento = CNPJ de quem emitiu (matriz ou filial); municipioEstabelecimento e
 * municipioIncidencia separam ISS do próprio município (atividade 14 do PGDAS-D) de outro município (13).
 */
export type NotaDoMes = {
  valor_servico: number | string;
  iss_retido: boolean;
  cativ_sn: string | null;
  estabelecimento?: string;
  municipioEstabelecimento?: string | null;
  municipioIncidencia?: string | null;
  cativEmpresa?: string | null;
};

/** Tipo de ISS da parcela, como as atividades de serviço do PGDAS-D: 15 retido, 13 outro município, 14 próprio. */
export type TipoIss = "retido" | "outro_municipio" | "proprio";
const ROTULO_ISS: Record<TipoIss, string> = { retido: "ISS retido (15)", outro_municipio: "ISS para outro município (13)", proprio: "ISS do próprio município (14)" };
export type MesHistorico = { competencia: string; receita: number | string; folha: number | string | null };

export type Apuracao = ResultadoApuracao & {
  competencia: string;
  receitaDoMes: Valor;
  rbt12Origem: "doze_meses" | "proporcional";
  mesesSemDado: string[];
  /** Falta mês no histórico (fora do início de atividade): o valor não vale para pagar até completar. */
  incompleto: boolean;
  folhaCompleta: boolean;
};

/**
 * Receitas do mês: uma parcela por estabelecimento, anexo e tipo de ISS (cada parcela é arredondada à parte,
 * como no PGDAS-D). issFixo: sociedade de profissionais (ISS em valor fixo pago ao município, fora do DAS).
 */
export function receitasDasNotas(notas: readonly NotaDoMes[], cativEmpresa: string | null, issFixo: boolean): { receitas: Receita[]; avisos: string[] } {
  const grupos = new Map<string, { estab: string; anexo: AnexoAtividade; tipo: TipoIss; valor: Decimal }>();
  const avisos: string[] = [];
  let semAtividade = 0;
  let outroMunicipio = 0;
  const estabs = new Set(notas.map((n) => n.estabelecimento ?? ""));
  for (const n of notas) {
    let anexo = anexoDoCAtv(n.cativ_sn ?? n.cativEmpresa ?? cativEmpresa);
    if (anexo === "fora") continue;
    if (anexo === null) { anexo = "III"; semAtividade++; }
    const outro = Boolean(n.municipioIncidencia && n.municipioEstabelecimento && n.municipioIncidencia !== n.municipioEstabelecimento);
    const tipo: TipoIss = n.iss_retido || issFixo ? "retido" : outro ? "outro_municipio" : "proprio";
    if (tipo === "outro_municipio") outroMunicipio++;
    const estab = n.estabelecimento ?? "";
    const chave = `${estab}|${anexo}|${tipo}`;
    const g = grupos.get(chave) ?? { estab, anexo, tipo, valor: new Decimal(0) };
    g.valor = g.valor.plus(lerValor(String(n.valor_servico)));
    grupos.set(chave, g);
  }
  if (semAtividade > 0) avisos.push(`${semAtividade} ${semAtividade === 1 ? "nota sem" : "notas sem"} atividade do Simples (cAtvSN) no serviço nem na empresa: calculadas no Anexo III. Preencha a atividade no cadastro.`);
  if (outroMunicipio > 0) avisos.push(`${outroMunicipio} ${outroMunicipio === 1 ? "nota com" : "notas com"} ISS devido a outro município: confira o município de incidência antes de declarar.`);
  const doc = (c: string) => (c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c);
  const receitas = [...grupos.values()]
    .sort((a, b) => `${a.estab}|${a.anexo}|${a.tipo}`.localeCompare(`${b.estab}|${b.anexo}|${b.tipo}`))
    .map((g) => ({
      anexo: g.anexo,
      issRetido: g.tipo === "retido",
      valor: g.valor.toFixed(2),
      descricao: `${estabs.size > 1 && g.estab ? `${doc(g.estab)} · ` : ""}Anexo ${g.anexo === "V_fator_r" ? "III ou V (fator R)" : g.anexo} · ${issFixo && g.tipo === "retido" ? "ISS fixo" : ROTULO_ISS[g.tipo]}`,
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
  const incompleto = !proporcional && mesesSemDado.length > 0;
  if (incompleto) extras.push(`Faltam ${mesesSemDado.length} ${mesesSemDado.length === 1 ? "mês" : "meses"} no histórico dos 12 meses: importe o extrato do PGDAS-D ou preencha antes de usar o valor.`);
  return {
    ...r,
    avisos: [...avisos, ...extras, ...r.avisos],
    competencia: p.competencia,
    receitaDoMes,
    rbt12Origem: proporcional ? "proporcional" : "doze_meses",
    mesesSemDado,
    incompleto,
    folhaCompleta,
  };
}
