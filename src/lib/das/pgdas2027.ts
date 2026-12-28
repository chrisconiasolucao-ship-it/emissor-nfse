import Decimal from "decimal.js";
import { lerValor } from "@/lib/money";
import type { MesHistorico, NotaDoMes } from "./apuracao";
import type { ResultadoApuracao } from "./calculo";
import type { Tributo } from "./tabelas";
import SIAFI from "./siafi.json";

/**
 * PGDAS-D 2027 pela API da Receita (Receita Integra, documentação de 12/2026: docs-integrarfb.estaleiro.serpro.gov.br,
 * servicos/simples-nacional/pgdasd2027). Aqui só o que não fala com a rede: montar o "dados" do serviço
 * Entregar declaração (TRANSDECLARACAO11) a partir das notas do mês e comparar os valores devidos.
 *
 * As atividades do PGDAS-D 2027 (ids 1 a 14) são as mesmas da NFS-e (cAtvSN 07 a 14, tabela atividade_simples):
 * 07 ISS só no Anexo III, 08 contábil com ISS fixo, 09 fator R, 10 transporte municipal, 11 locação sem ISS,
 * 12 e 13 construção civil (III e IV), 14 Anexo IV. As antigas 13/14/15 (ISS de outro município, próprio, retido)
 * acabaram: o município vai em cada parcela e a retenção vira a qualificação tributária 13 (Retenção de ISS).
 */

/** Códigos de tributo do PGDAS-D 2027 (Dados de domínio). PIS e COFINS saem em 2027 (CBS no lugar). */
export const CODIGO_TRIBUTO: Partial<Record<Tributo, number>> = {
  IRPJ: 1001, CSLL: 1002, CPP: 1006, ICMS: 1007, IPI: 1008, ISS: 1010, CBS: 333333, IBS: 2756,
};
const NOME_CODIGO = new Map<number, string>(Object.entries(CODIGO_TRIBUTO).map(([t, c]) => [c!, t === "CPP" ? "INSS/CPP" : t]));
export const nomeTributo = (codigo: number) => NOME_CODIGO.get(codigo) ?? `Tributo ${codigo}`;

export const ATIVIDADES_2027: Record<number, string> = {
  1: "Revenda de mercadorias e venda de industrializadas (Anexo I)",
  2: "Demais bens materiais, sem ICMS (Anexo I)",
  3: "Industrializadas com incentivo na Zona Franca de Manaus (Anexo II)",
  4: "Demais bens materiais com incentivo na ZFM, sem ICMS (Anexo II)",
  5: "Transporte intermunicipal e interestadual (Anexo III)",
  6: "Serviços de comunicação (Anexo III)",
  7: "Serviços com ISS, só no Anexo III",
  8: "Serviços contábeis com ISS fixo no município (Anexo III)",
  9: "Serviços sujeitos ao fator R (Anexo III ou V)",
  10: "Transporte municipal de passageiros, subitem 16.01 (Anexo III)",
  11: "Locação de bens móveis e intangíveis, sem ISS (Anexo III)",
  12: "Construção civil, subitens 7.02 e 7.05 (Anexo III)",
  13: "Construção civil, subitens 7.02 e 7.05 (Anexo IV)",
  14: "Prestação de serviços (Anexo IV)",
};

/** Qualificação tributária 13 (Retenção de ISS), no ISS (1010). */
const RETENCAO_ISS = { codigoTributo: 1010, id: 13 } as const;

const UF_IBGE: Record<string, string> = {
  "11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO", "21": "MA", "22": "PI", "23": "CE", "24": "RN",
  "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA", "31": "MG", "32": "ES", "33": "RJ", "35": "SP", "41": "PR", "42": "SC",
  "43": "RS", "50": "MS", "51": "MT", "52": "GO", "53": "DF",
};
export const ufDoIbge = (ibge: string | null | undefined) => (ibge ? UF_IBGE[ibge.slice(0, 2)] ?? null : null);
/** O PGDAS-D usa o código de município da Receita (SIAFI/TOM, 4 dígitos), não o do IBGE (7) que vai na NFS-e. */
export const siafiDoIbge = (ibge: string | null | undefined) => (ibge ? (SIAFI as Record<string, string>)[ibge] ?? null : null);

/** "AAAA-MM-01" → 202701 */
export const paDe = (competencia: string) => Number(competencia.slice(0, 4) + competencia.slice(5, 7));
const num = (d: Decimal) => Number(d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));

export type Qualificacao = { codigoTributo: number; id: number };
export type ReceitaAtividade = {
  estabelecimento: string;
  valor: number;
  codigoMunicipio: string | null;
  uf: string | null;
  reducoes: null;
  reducoesCestaBasica: null;
  qualificacoesTributarias: Qualificacao[];
  exigibilidadesSuspensas: null;
};
export type Atividade = { idAtividade: number; valorAtividade: number; mercadoExterno: boolean; receitasAtividade: ReceitaAtividade[] };
export type DadosEntregar = {
  cnpjCompleto: string;
  pa: number;
  indicadorTransmissao: boolean;
  indicadorComparacao: boolean;
  declaracao: {
    tipoDeclaracao: 1 | 2;
    receitaPaMercadoInterno: number;
    receitaPaMercadoExterno: number;
    valorFixoIcms: null;
    valorFixoIss: null;
    naoOptante: null;
    receitasBrutasAnteriores?: { pa: number; valorInterno: number; valorExterno: number }[];
    folhasSalario?: { pa: number; valor: number }[];
    atividades: Atividade[];
  };
  valoresParaComparacao?: ValorDevido[];
};
export type ValorDevido = { codigoTributo: number; valor: number };

export type Estabelecimento = { cnpj: string; cod_municipio: string | null };

export type MontarDeclaracao = {
  competencia: string;
  estabs: readonly Estabelecimento[];
  notas: readonly NotaDoMes[];
  cativEmpresa: string | null;
  issFixo: boolean;
  tipoDeclaracao: 1 | 2;
  /** 1º período como optante: manda as receitas brutas anteriores e as folhas anteriores (regra do serviço). */
  primeiroPeriodo: boolean;
  /** Histórico do grupo (12 meses antes) e o próprio mês (folha do PA). */
  historico: readonly MesHistorico[];
  folhaDoMes: string | number | null;
};

export type Declaracao = { dados: DadosEntregar | null; pendencias: string[]; avisos: string[]; matriz: string | null };

/** Matriz (ordem 0001) do grupo; sem ela no sistema, o primeiro estabelecimento. */
export function matrizDe(estabs: readonly Estabelecimento[]): Estabelecimento | null {
  return estabs.find((e) => e.cnpj.slice(8, 12) === "0001") ?? estabs[0] ?? null;
}

/**
 * Monta o "dados" de Entregar declaração (sem transmitir e sem comparação; quem chama liga os indicadores).
 * Uma atividade por id; dentro dela, uma parcela por estabelecimento, município de incidência e retenção de ISS.
 * pendencias: o que impede mandar (nota sem atividade, fator R sem folha...). avisos: conferir, mas não impede.
 */
export function montarDeclaracao(p: MontarDeclaracao): Declaracao {
  const pendencias: string[] = [];
  const avisos: string[] = [];
  const matriz = matrizDe(p.estabs);
  if (!matriz) return { dados: null, pendencias: ["Nenhum estabelecimento ativo desta empresa."], avisos, matriz: null };
  if (p.competencia < "2027-01-01") pendencias.push("A API do PGDAS-D 2027 vale a partir do período de apuração de janeiro/2027.");
  const municipioMatriz = matriz.cod_municipio;
  const parcelas = new Map<string, { id: number; estab: string; municipio: string | null; retido: boolean; valor: Decimal }>();
  let semAtividade = 0;
  let semSiafi = 0;
  let fixoForaDo8 = 0;
  for (const n of p.notas) {
    const codigo = n.cativ_sn ?? n.cativEmpresa ?? p.cativEmpresa;
    if (codigo === "90") continue;
    const id = codigo && /^\d{2}$/.test(codigo) ? Number(codigo) : NaN;
    if (!ATIVIDADES_2027[id]) { semAtividade++; continue; }
    const estab = n.estabelecimento || matriz.cnpj;
    const incid = n.municipioIncidencia ?? n.municipioEstabelecimento ?? municipioMatriz;
    const outro = incid && municipioMatriz && incid !== municipioMatriz ? incid : null;
    const retido = Boolean(n.iss_retido) && !p.issFixo;
    if (p.issFixo && id !== 8) fixoForaDo8++;
    const chave = `${id}|${estab}|${outro ?? ""}|${retido ? 1 : 0}`;
    const g = parcelas.get(chave) ?? { id, estab, municipio: outro, retido, valor: new Decimal(0) };
    g.valor = g.valor.plus(lerValor(String(n.valor_servico)));
    parcelas.set(chave, g);
  }
  if (semAtividade > 0) pendencias.push(`${semAtividade} ${semAtividade === 1 ? "nota sem" : "notas sem"} atividade do Simples (cAtvSN) no serviço nem na empresa. Preencha a atividade no cadastro antes de mandar.`);
  if (fixoForaDo8 > 0) avisos.push("Empresa com ISS fixo: no PGDAS-D 2027 o ISS fixo só existe na atividade 8 (serviços contábeis). Confira a atividade das notas.");

  const porAtividade = new Map<number, Atividade>();
  for (const g of [...parcelas.values()].sort((a, b) => a.id - b.id || `${a.estab}${a.municipio}`.localeCompare(`${b.estab}${b.municipio}`))) {
    if (g.valor.isZero()) continue;
    const ibge = g.municipio ?? municipioMatriz;
    const siafi = g.municipio ? siafiDoIbge(g.municipio) : null;
    if (g.municipio && !siafi) semSiafi++;
    const a = porAtividade.get(g.id) ?? { idAtividade: g.id, valorAtividade: 0, mercadoExterno: false, receitasAtividade: [] };
    a.receitasAtividade.push({
      estabelecimento: g.estab,
      valor: num(g.valor),
      codigoMunicipio: siafi,
      uf: ufDoIbge(ibge),
      reducoes: null,
      reducoesCestaBasica: null,
      qualificacoesTributarias: g.retido ? [{ ...RETENCAO_ISS }] : [],
      exigibilidadesSuspensas: null,
    });
    porAtividade.set(g.id, a);
  }
  if (semSiafi > 0) pendencias.push("Município de incidência sem código da Receita (SIAFI). Confira o município das notas.");
  const atividades = [...porAtividade.values()];
  // o valor da atividade é a soma das parcelas já arredondadas (MSG_ISN_021: soma das atividades = receita do PA)
  for (const a of atividades) a.valorAtividade = num(a.receitasAtividade.reduce((s, r) => s.plus(r.valor), new Decimal(0)));
  const receita = atividades.reduce((s, a) => s.plus(a.valorAtividade), new Decimal(0));

  const pa = paDe(p.competencia);
  const doMes = (c: string) => p.historico.find((h) => h.competencia === c);
  const declaracao: DadosEntregar["declaracao"] = {
    tipoDeclaracao: p.tipoDeclaracao,
    receitaPaMercadoInterno: num(receita),
    receitaPaMercadoExterno: 0,
    valorFixoIcms: null,
    valorFixoIss: null,
    naoOptante: null,
    atividades,
  };
  const meses = Array.from({ length: 12 }, (_, i) => {
    const [ano, mes] = p.competencia.split("-").map(Number) as [number, number];
    const d = new Date(Date.UTC(ano, mes - 13 + i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
  });
  if (p.primeiroPeriodo) {
    declaracao.receitasBrutasAnteriores = meses.filter((c) => doMes(c)).map((c) => ({ pa: paDe(c), valorInterno: num(lerValor(String(doMes(c)!.receita))), valorExterno: 0 }));
    if (declaracao.receitasBrutasAnteriores.length === 0) avisos.push("1º período como optante sem receitas anteriores no histórico: confira se a empresa começou agora.");
  }
  // folha só quando alguma atividade pede (MSG_ISN_045: folha mandada sem atividade que precise)
  if (porAtividade.has(9)) {
    if (p.folhaDoMes === null || p.folhaDoMes === undefined || p.folhaDoMes === "") {
      pendencias.push("Atividade sujeita ao fator R (9) sem a folha do próprio mês: preencha a Folha do mês na aba Apuração do mês.");
    } else {
      const folhas = p.primeiroPeriodo
        ? meses.filter((c) => doMes(c)?.folha !== null && doMes(c)?.folha !== undefined).map((c) => ({ pa: paDe(c), valor: num(lerValor(String(doMes(c)!.folha))) }))
        : [];
      folhas.push({ pa, valor: num(lerValor(String(p.folhaDoMes))) });
      declaracao.folhasSalario = folhas;
    }
  }
  if (atividades.length === 0 && pendencias.length === 0) avisos.push("Sem receita no mês: a declaração vai zerada (sem movimento).");
  return {
    dados: { cnpjCompleto: matriz.cnpj, pa, indicadorTransmissao: false, indicadorComparacao: false, declaracao },
    pendencias,
    avisos,
    matriz: matriz.cnpj,
  };
}

/** Valores devidos pelo nosso cálculo, no formato da API (soma por tributo das parcelas, já arredondadas). */
export function valoresDoCalculo(r: Pick<ResultadoApuracao, "parcelas">): ValorDevido[] {
  const soma = new Map<number, Decimal>();
  for (const p of r.parcelas) {
    for (const t of p.tributos) {
      const codigo = CODIGO_TRIBUTO[t.tributo];
      if (codigo === undefined) continue;
      soma.set(codigo, (soma.get(codigo) ?? new Decimal(0)).plus(lerValor(t.valor)));
    }
  }
  return [...soma.entries()].map(([codigoTributo, v]) => ({ codigoTributo, valor: num(v) })).filter((v) => v.valor > 0).sort((a, b) => a.codigoTributo - b.codigoTributo);
}

export type LinhaComparacao = { codigoTributo: number; nome: string; nosso: number; receita: number; diferenca: number };

/** Lado a lado, tributo a tributo. igual só se todos batem no centavo (a Receita não transmite com 0,01 de diferença). */
export function comparar(nossos: readonly ValorDevido[], daReceita: readonly ValorDevido[]): { linhas: LinhaComparacao[]; igual: boolean; totalNosso: number; totalReceita: number } {
  const codigos = [...new Set([...nossos, ...daReceita].map((v) => v.codigoTributo))].sort((a, b) => a - b);
  const valor = (l: readonly ValorDevido[], c: number) => l.filter((v) => v.codigoTributo === c).reduce((s, v) => s.plus(new Decimal(v.valor)), new Decimal(0));
  const linhas = codigos.map((c) => {
    const n = valor(nossos, c);
    const r = valor(daReceita, c);
    return { codigoTributo: c, nome: nomeTributo(c), nosso: num(n), receita: num(r), diferenca: num(r.minus(n)) };
  });
  const total = (k: "nosso" | "receita") => num(linhas.reduce((s, l) => s.plus(new Decimal(l[k])), new Decimal(0)));
  return { linhas, igual: linhas.every((l) => l.diferenca === 0), totalNosso: total("nosso"), totalReceita: total("receita") };
}

/** Lê a lista valoresDevidos que a Receita devolve (números ou textos). */
export function lerValoresDevidos(v: unknown): ValorDevido[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => ({ codigoTributo: Number((x as { codigoTributo?: unknown }).codigoTributo), valor: num(lerValor(String((x as { valor?: unknown }).valor ?? "0"))) }))
    .filter((x) => Number.isFinite(x.codigoTributo));
}
