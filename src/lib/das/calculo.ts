import Decimal from "decimal.js";
import { lerValor, type Valor } from "@/lib/money";
import { FATOR_R_MINIMO, ISS_MAXIMO, SUBLIMITE, TABELAS, TETO, type Anexo, type Faixa, type Tabelas, type Tributo } from "./tabelas";

/**
 * Cálculo do DAS do Simples Nacional (LC 123/2006, art. 18): alíquota efetiva = (RBT12 × nominal − dedução) ÷ RBT12,
 * valor de cada tributo = receita × alíquota efetiva × repartição da faixa. Tudo em decimal.js, sem number.
 * As regras de arredondamento são conferidas contra PGDAS-D reais (etapa 8 do plano de módulos).
 */
const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const ZERO = new D(0);

/** "V_fator_r": atividade do Anexo V que vai para o III quando o fator R chega a 28%. */
export type AnexoAtividade = Anexo | "V_fator_r";

/**
 * semTributos: tributos já pagos fora do DAS nesta parcela, como no PGDAS-D: ICMS por substituição tributária,
 * PIS e COFINS monofásicos. ISS retido pelo tomador pode vir por issRetido ou aqui.
 */
export type Receita = { anexo: AnexoAtividade; valor: Valor; issRetido?: boolean; semTributos?: readonly Tributo[]; descricao?: string; atividade?: string | null };

export type ResultadoTributo = { tributo: Tributo; percentual: string; valor: Valor };

export type ResultadoParcela = {
  descricao: string | null;
  /** Atividade do Simples (cAtvSN, a mesma do PGDAS-D 2027), quando a parcela veio das notas. */
  atividade: string | null;
  anexoInformado: AnexoAtividade;
  anexo: Anexo;
  faixa: number;
  nominal: string;
  deduzir: Valor;
  /** Alíquota efetiva em %, com 4 casas para mostrar; o cálculo usa a precisão cheia. */
  aliquotaEfetiva: string;
  receita: Valor;
  tributos: ResultadoTributo[];
  /** ISS retido pelo tomador ou ICMS/ISS pago fora (faixa 6 ou acima do sublimite): fica fora do DAS. */
  foraDoDas: ResultadoTributo[];
  valor: Valor;
};

export type ResultadoApuracao = {
  rbt12: Valor;
  fatorR: string | null;
  parcelas: ResultadoParcela[];
  total: Valor;
  avisos: string[];
};

const dinheiro = (d: Decimal): Valor => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

export function faixaDe(anexo: Anexo, rbt12: Decimal, tabelas: Tabelas = TABELAS): { faixa: Faixa; numero: number } {
  const tabela = tabelas[anexo];
  const i = tabela.findIndex((f) => rbt12.lessThanOrEqualTo(f.ate));
  const numero = i === -1 ? tabela.length : i + 1;
  return { faixa: tabela[numero - 1]!, numero };
}

/** Alíquota efetiva como fração (0.0712… = 7,12…%). RBT12 zero ⇒ primeira faixa, sem dedução. */
export function aliquotaEfetiva(anexo: Anexo, rbt12In: Valor | Decimal, tabelas: Tabelas = TABELAS): Decimal {
  const rbt12 = new D(lerValor(rbt12In));
  const { faixa } = faixaDe(anexo, rbt12, tabelas);
  const nominal = new D(faixa.nominal).div(100);
  if (rbt12.isZero()) return nominal;
  return rbt12.mul(nominal).minus(faixa.deduzir).div(rbt12);
}

/** Fator R = folha dos 12 meses (salários, pró-labore, encargos) ÷ RBT12. Sem receita, não há fator. */
export function fatorR(folha12: Valor, rbt12: Valor): Decimal | null {
  const r = lerValor(rbt12);
  if (r.isZero()) return null;
  return new D(lerValor(folha12)).div(r);
}

/**
 * RBT12 de quem começou há menos de 12 meses (LC 123, art. 18, §§ 1º e 2º): no 1º mês, receita do mês × 12;
 * depois, média dos meses anteriores × 12. Receitas: meses anteriores à apuração, do mais antigo ao mais novo.
 */
export function rbt12Proporcional(anteriores: readonly Valor[], receitaDoMes: Valor): Valor {
  if (anteriores.length === 0) return dinheiro(new D(lerValor(receitaDoMes)).mul(12));
  const soma = anteriores.reduce((a, v) => a.plus(lerValor(v)), new D(0));
  return dinheiro(soma.div(anteriores.length).mul(12));
}

/**
 * Repartição de uma parcela: cada tributo arredondado na 2ª casa. ISS da 5ª faixa acima de 5% efetivo é limitado
 * a 5% e a diferença vai, na proporção, para os tributos federais da mesma faixa.
 */
export function repartir(faixa: Faixa, efetiva: Decimal): { tributo: Tributo; percentual: Decimal }[] {
  const itens = (Object.entries(faixa.reparticao) as [Tributo, string][])
    .map(([tributo, p]) => ({ tributo, percentual: efetiva.mul(p).div(100) }))
    .filter((t) => !t.percentual.isZero());
  const iss = itens.find((t) => t.tributo === "ISS");
  const maximo = new D(ISS_MAXIMO).div(100);
  if (iss && iss.percentual.greaterThan(maximo)) {
    const sobra = iss.percentual.minus(maximo);
    iss.percentual = maximo;
    const federais = itens.filter((t) => t.tributo !== "ISS" && t.tributo !== "ICMS");
    const base = federais.reduce((a, t) => a.plus(t.percentual), new D(0));
    for (const t of federais) t.percentual = t.percentual.plus(sobra.mul(t.percentual).div(base));
  }
  return itens;
}

/** Apuração de um mês: uma parcela por atividade (anexo, com ou sem ISS retido). */
export function apurar(p: { rbt12: Valor; folha12?: Valor | null; receitas: readonly Receita[]; tabelas?: Tabelas }): ResultadoApuracao {
  const tabelas = p.tabelas ?? TABELAS;
  const rbt12 = new D(lerValor(p.rbt12));
  const avisos: string[] = [];
  const fr = p.folha12 !== undefined && p.folha12 !== null ? fatorR(p.folha12, p.rbt12) : null;
  if (rbt12.greaterThan(TETO)) avisos.push("RBT12 acima de R$ 4.800.000,00: a empresa ultrapassou o teto do Simples Nacional.");
  else if (rbt12.greaterThan(SUBLIMITE)) avisos.push("RBT12 acima do sublimite de R$ 3.600.000,00: ICMS e ISS são pagos fora do DAS.");
  const parcelas = p.receitas.filter((r) => !lerValor(r.valor).isZero()).map((r): ResultadoParcela => {
    let anexo: Anexo;
    if (r.anexo === "V_fator_r") {
      if (fr === null) {
        avisos.push("Atividade sujeita ao fator R sem a folha dos 12 meses: calculada no Anexo V.");
        anexo = "V";
      } else anexo = fr.greaterThanOrEqualTo(FATOR_R_MINIMO) ? "III" : "V";
    } else anexo = r.anexo;
    const { faixa, numero } = faixaDe(anexo, rbt12, tabelas);
    const efetiva = aliquotaEfetiva(anexo, rbt12, tabelas);
    const receita = new D(lerValor(r.valor));
    const acimaSublimite = rbt12.greaterThan(SUBLIMITE);
    const repartidos = repartir(faixa, efetiva).map((t) => ({ tributo: t.tributo, percentual: t.percentual, valor: receita.mul(t.percentual) }));
    const fora = (t: Tributo) => (t === "ISS" && (r.issRetido || acimaSublimite)) || (t === "ICMS" && acimaSublimite) || (r.semTributos ?? []).includes(t);
    const mostrar = (t: { tributo: Tributo; percentual: Decimal; valor: Decimal }): ResultadoTributo =>
      ({ tributo: t.tributo, percentual: t.percentual.mul(100).toDecimalPlaces(4).toFixed(4), valor: dinheiro(t.valor) });
    const tributos = repartidos.filter((t) => !fora(t.tributo)).map(mostrar);
    const foraDoDas = repartidos.filter((t) => fora(t.tributo)).map(mostrar);
    const valor = tributos.reduce((a, t) => a.plus(t.valor), ZERO);
    return {
      descricao: r.descricao ?? null,
      atividade: r.atividade ?? null,
      anexoInformado: r.anexo,
      anexo,
      faixa: numero,
      nominal: faixa.nominal,
      deduzir: dinheiro(new D(faixa.deduzir)),
      aliquotaEfetiva: efetiva.mul(100).toDecimalPlaces(4).toFixed(4),
      receita: dinheiro(receita),
      tributos,
      foraDoDas,
      valor: dinheiro(valor),
    };
  });
  const total = parcelas.reduce((a, x) => a.plus(x.valor), ZERO);
  return {
    rbt12: dinheiro(rbt12),
    fatorR: fr === null ? null : fr.mul(100).toDecimalPlaces(2).toFixed(2),
    parcelas,
    total: dinheiro(total),
    avisos: [...new Set(avisos)],
  };
}
