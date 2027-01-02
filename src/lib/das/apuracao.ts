import Decimal from "decimal.js";
import { lerValor, type Valor } from "@/lib/money";
import { aliquotaEfetiva, apurar, faixaDe, fatorR, rbt12Proporcional, repartir, type AnexoAtividade, type Receita, type ResultadoApuracao } from "./calculo";
import { FATOR_R_MINIMO, tabelasDe, type Anexo, type Tributo } from "./tabelas";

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

/** Os 12 meses anteriores à competência, do mais antigo ao mais novo. */
export function dozeMeses(competencia: string): string[] {
  return Array.from({ length: 12 }, (_, i) => mesAntes(competencia, 12 - i));
}

/**
 * Primeiro período de apuração com a janela nova do RBT12 e da folha (FS12): a LC 214/2025 mudou para os 12 meses
 * anteriores ao mês que antecede o período (pula o mês anterior), e a Resolução CGSN 200/2026 suspendeu a mudança
 * em 01 e 02/2027 (DOU 29/12/2026). Ex.: PA 02/2027 = fev/2026 a jan/2027; PA 03/2027 = fev/2026 a jan/2027.
 */
export const INICIO_JANELA_NOVA = "2027-03-01";

/** Meses do RBT12 e do fator R do período de apuração, do mais antigo ao mais novo. */
export function janelaDoRbt12(competencia: string): string[] {
  return competencia >= INICIO_JANELA_NOVA ? dozeMeses(mesAntes(competencia, 1)) : dozeMeses(competencia);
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

/**
 * Receita que acompanha a folha do mês ao guardar no histórico: a do extrato ou digitada fica como está; a que veio
 * das notas (ou não existe ainda) é a soma atual das notas.
 */
export function receitaParaGuardar(guardado: (MesHistorico & { origem: string }) | null, receitaDasNotas: Valor): { receita: Valor; origem: string } {
  return guardado && guardado.origem !== "notas"
    ? { receita: lerValor(String(guardado.receita)).toFixed(2), origem: guardado.origem }
    : { receita: lerValor(receitaDasNotas).toFixed(2), origem: "notas" };
}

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
  const grupos = new Map<string, { estab: string; anexo: AnexoAtividade; tipo: TipoIss; semIss: boolean; atividade: string | null; valor: Decimal }>();
  const avisos: string[] = [];
  let semAtividade = 0;
  let outroMunicipio = 0;
  const estabs = new Set(notas.map((n) => n.estabelecimento ?? ""));
  for (const n of notas) {
    const codigo = n.cativ_sn ?? n.cativEmpresa ?? cativEmpresa;
    let anexo = anexoDoCAtv(codigo);
    // atividade 11 (locação de bens móveis e intangíveis): Anexo III sem a parcela do ISS (LC 123, art. 18, § 5º-B, VI e § 5º-I)
    const semIss = codigo === "11";
    if (anexo === "fora") continue;
    if (anexo === null) { anexo = "III"; semAtividade++; }
    const outro = Boolean(n.municipioIncidencia && n.municipioEstabelecimento && n.municipioIncidencia !== n.municipioEstabelecimento);
    const tipo: TipoIss = n.iss_retido || issFixo ? "retido" : outro ? "outro_municipio" : "proprio";
    if (tipo === "outro_municipio") outroMunicipio++;
    const estab = n.estabelecimento ?? "";
    // uma parcela por atividade (como no PGDAS-D), estabelecimento e tipo de ISS
    const atividade = codigo && /^\d{2}$/.test(codigo) ? codigo : null;
    const chave = `${estab}|${anexo}|${atividade ?? ""}|${tipo}|${semIss ? 1 : 0}`;
    const g = grupos.get(chave) ?? { estab, anexo, tipo, semIss, atividade, valor: new Decimal(0) };
    g.valor = g.valor.plus(lerValor(String(n.valor_servico)));
    grupos.set(chave, g);
  }
  if (semAtividade > 0) avisos.push(`${semAtividade} ${semAtividade === 1 ? "nota sem" : "notas sem"} atividade do Simples (cAtvSN) no serviço nem na empresa: calculadas no Anexo III. Preencha a atividade no cadastro.`);
  if (outroMunicipio > 0) avisos.push(`${outroMunicipio} ${outroMunicipio === 1 ? "nota com" : "notas com"} ISS devido a outro município: confira o município de incidência antes de declarar.`);
  const doc = (c: string) => (c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c);
  const receitas = [...grupos.values()]
    .sort((a, b) => `${a.estab}|${a.anexo}|${a.atividade}|${a.tipo}|${a.semIss}`.localeCompare(`${b.estab}|${b.anexo}|${b.atividade}|${b.tipo}|${b.semIss}`))
    .map((g): Receita => ({
      anexo: g.anexo,
      atividade: g.atividade,
      issRetido: g.tipo === "retido",
      ...(g.semIss ? { semTributos: ["ISS"] as const } : {}),
      valor: g.valor.toFixed(2),
      descricao: `${estabs.size > 1 && g.estab ? `${doc(g.estab)} · ` : ""}Anexo ${g.anexo === "V_fator_r" ? "III ou V (fator R)" : g.anexo} · ${g.semIss ? "sem ISS (locação e intangíveis)" : issFixo && g.tipo === "retido" ? "ISS fixo" : ROTULO_ISS[g.tipo]}`,
    }));
  return { receitas, avisos };
}

/**
 * RBT12 e folha de 12 meses do período de apuração, a partir do histórico, com o proporcional de quem começou há
 * menos de 12 meses. receitaDoMes só entra no proporcional do 1º mês (receita do mês × 12).
 */
export function baseDoRbt12(p: { competencia: string; historico: readonly MesHistorico[]; receitaDoMes: Valor; inicioAtividade: string | null; meses?: readonly string[] }) {
  const meses = p.meses ?? janelaDoRbt12(p.competencia);
  const doMes = (c: string) => p.historico.find((h) => h.competencia === c);
  const inicio = p.inicioAtividade ? `${p.inicioAtividade.slice(0, 7)}-01` : null;
  const ativos = inicio ? meses.filter((c) => c >= inicio) : meses;
  const proporcional = inicio !== null && ativos.length < 12;
  const mesesSemDado = ativos.filter((c) => !doMes(c));
  const valores = ativos.map((c) => String(doMes(c)?.receita ?? "0"));
  const rbt12 = proporcional
    ? rbt12Proporcional(valores, p.receitaDoMes)
    : valores.reduce((a, v) => a.plus(lerValor(v)), new Decimal(0)).toFixed(2);
  const folhas = ativos.map((c) => doMes(c)?.folha);
  const folhaCompleta = ativos.length > 0 && folhas.every((f) => f !== null && f !== undefined);
  const folhaSoma = folhas.reduce<Decimal>((a, f) => a.plus(lerValor(String(f ?? "0"))), new Decimal(0));
  // fator R proporcional: folha média × 12 contra o RBT12 proporcional
  const folha12 = !folhaCompleta ? null : proporcional && ativos.length > 0 ? folhaSoma.div(ativos.length).mul(12).toFixed(2) : folhaSoma.toFixed(2);
  const incompleto = !proporcional && mesesSemDado.length > 0;
  return { rbt12, folha12, folhaCompleta, proporcional, mesesSemDado, incompleto };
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
  const { receitas, avisos } = receitasDasNotas(p.notas, p.cativEmpresa, p.issFixo);
  const receitaDoMes = receitas.reduce((a, r) => a.plus(r.valor), new Decimal(0)).toFixed(2);
  const b = baseDoRbt12({ competencia: p.competencia, historico: p.historico, receitaDoMes, inicioAtividade: p.inicioAtividade });
  const r = apurar({ rbt12: b.rbt12, folha12: b.folha12, receitas, tabelas: tabelasDe(p.competencia) });
  const extras: string[] = [];
  if (b.incompleto) extras.push(`Faltam ${b.mesesSemDado.length} ${b.mesesSemDado.length === 1 ? "mês" : "meses"} no histórico dos 12 meses: importe o extrato do PGDAS-D ou preencha em Configurações antes de usar o valor.`);
  return {
    ...r,
    avisos: [...avisos, ...extras, ...r.avisos],
    competencia: p.competencia,
    receitaDoMes,
    rbt12Origem: b.proporcional ? "proporcional" : "doze_meses",
    mesesSemDado: b.mesesSemDado,
    incompleto: b.incompleto,
    folhaCompleta: b.folhaCompleta,
  };
}

export type AliquotaDoAnexo = {
  anexoInformado: AnexoAtividade;
  anexo: Anexo;
  faixa: number;
  nominal: string;
  deduzir: Valor;
  /** Alíquota efetiva em %, 4 casas (memória de cálculo). */
  efetiva: string;
  /** O que vai na nota (pTotTribSN), 2 casas. */
  naNota: string;
  /** Parte de cada tributo na alíquota, em pontos percentuais (4 casas). */
  tributos: { tributo: Tributo; percentual: string }[];
};

export type AliquotaParaNotas = {
  /** Mês apurado (M), cuja receita fecha o RBT12. */
  competenciaBase: string;
  /** Mês do período de apuração cuja alíquota se calcula (M + 1). */
  competenciaRbt12: string;
  /** Mês das notas que usam a alíquota (M + 2). */
  competenciaNotas: string;
  receitaBase: Valor;
  receitaBaseOrigem: "historico" | "notas";
  rbt12: Valor;
  rbt12Origem: "doze_meses" | "proporcional";
  fatorR: string | null;
  mesesSemDado: string[];
  incompleto: boolean;
  aliquotas: AliquotaDoAnexo[];
  avisos: string[];
};

const ORDEM_ANEXO: AnexoAtividade[] = ["I", "II", "III", "IV", "V_fator_r", "V"];

/**
 * Alíquota efetiva para as notas de M + 2, calculada na apuração de M, com o RBT12 dos 12 meses até M (o próprio
 * mês apurado entra). A partir do PA 03/2027 essa é a janela do próprio mês das notas (12 meses antes do mês
 * anterior); antes, era a do PA M + 1. Ex.: apurando novembro/2026, o RBT12 vai de dez/2025 a
 * nov/2026 e a alíquota vale para as notas de janeiro/2027. A repartição usa a tabela do mês das notas.
 */
export function aliquotaParaNotas(p: {
  competencia: string;
  historico: readonly MesHistorico[];
  receitaDoMes: Valor;
  inicioAtividade: string | null;
  anexos: readonly AnexoAtividade[];
}): AliquotaParaNotas {
  const competenciaRbt12 = mesAntes(p.competencia, -1);
  const competenciaNotas = mesAntes(p.competencia, -2);
  const doHist = p.historico.find((h) => h.competencia === p.competencia);
  const receitaBase = doHist ? lerValor(String(doHist.receita)).toFixed(2) : lerValor(p.receitaDoMes).toFixed(2);
  const historico = doHist ? p.historico : [...p.historico, { competencia: p.competencia, receita: receitaBase, folha: null }];
  // os 12 meses até M: é a janela nova do PA das notas (M + 2) e, na regra antiga, a do PA M + 1
  const b = baseDoRbt12({ competencia: competenciaRbt12, historico, receitaDoMes: receitaBase, inicioAtividade: p.inicioAtividade, meses: dozeMeses(competenciaRbt12) });
  const tabelas = tabelasDe(competenciaNotas);
  const avisos: string[] = [];
  const fr = b.folha12 === null ? null : fatorR(b.folha12, b.rbt12);
  const anexos = ORDEM_ANEXO.filter((a) => p.anexos.includes(a));
  if (anexos.includes("V_fator_r") && fr === null) avisos.push("Sem a folha de todos os 12 meses (inclusive a do mês apurado), a atividade sujeita ao fator R foi calculada no Anexo V.");
  if (b.incompleto) avisos.push(`Faltam ${b.mesesSemDado.length} ${b.mesesSemDado.length === 1 ? "mês" : "meses"} no histórico: a alíquota não vale até completar.`);
  const aliquotas = anexos.map((informado): AliquotaDoAnexo => {
    const anexo: Anexo = informado === "V_fator_r" ? (fr !== null && fr.greaterThanOrEqualTo(FATOR_R_MINIMO) ? "III" : "V") : informado;
    const rbt12 = new Decimal(b.rbt12);
    const { faixa, numero } = faixaDe(anexo, rbt12, tabelas);
    const efetiva = aliquotaEfetiva(anexo, rbt12, tabelas);
    return {
      anexoInformado: informado,
      anexo,
      faixa: numero,
      nominal: faixa.nominal,
      deduzir: new Decimal(faixa.deduzir).toFixed(2),
      efetiva: efetiva.mul(100).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
      naNota: efetiva.mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      tributos: repartir(faixa, efetiva).map((t) => ({ tributo: t.tributo, percentual: t.percentual.mul(100).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4) })),
    };
  });
  return {
    competenciaBase: p.competencia,
    competenciaRbt12,
    competenciaNotas,
    receitaBase,
    receitaBaseOrigem: doHist ? "historico" : "notas",
    rbt12: b.rbt12,
    rbt12Origem: b.proporcional ? "proporcional" : "doze_meses",
    fatorR: fr === null ? null : fr.mul(100).toDecimalPlaces(2).toFixed(2),
    mesesSemDado: b.mesesSemDado,
    incompleto: b.incompleto,
    aliquotas,
    avisos,
  };
}
