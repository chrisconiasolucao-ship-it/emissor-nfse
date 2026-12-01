import { lerValor, type Valor } from "@/lib/money";

/**
 * Leitura do "Extrato do Simples Nacional" (PGDAS-D) em texto: período de apuração, receita do PA, RBT12,
 * receitas brutas dos meses anteriores (mercado interno + externo) e folha de salários anteriores.
 * O texto vem do PDF (unpdf no servidor, pdftotext nos testes); a ordem das linhas é a do próprio extrato.
 */
export type ExtratoPgdas = {
  cnpjBasico: string;
  nome: string | null;
  /** "AAAA-MM-01" */
  periodo: string;
  receitaDoPeriodo: Valor;
  rbt12: Valor;
  /** Receita bruta por mês (interno + externo), incluindo o próprio PA. */
  receitas: { competencia: string; receita: Valor }[];
  /** Folha de salários por mês, quando o extrato traz (fator R). */
  folhas: { competencia: string; folha: Valor }[];
  totalDas: Valor | null;
};

export class ExtratoInvalido extends Error {}

const NUM = String.raw`(\d{1,3}(?:\.\d{3})*,\d{2})`;
const comp = (mmAaaa: string) => `${mmAaaa.slice(3, 7)}-${mmAaaa.slice(0, 2)}-01`;
const valor = (s: string) => lerValor(s).toFixed(2);

/** Pares "MM/AAAA valor" de um trecho do extrato. */
function pares(trecho: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const x of trecho.matchAll(new RegExp(String.raw`(\d{2}/\d{4})\s+${NUM}`, "g"))) m.set(comp(x[1]!), valor(x[2]!));
  return m;
}

function entre(texto: string, inicio: RegExp, fim: RegExp): string {
  const i = texto.search(inicio);
  if (i === -1) return "";
  const resto = texto.slice(i);
  const j = resto.slice(1).search(fim);
  return j === -1 ? resto : resto.slice(0, j + 1);
}

export function lerExtratoPgdas(texto: string): ExtratoPgdas {
  const t = texto.replace(/\r/g, "");
  if (!/Extrato do Simples Nacional/i.test(t)) throw new ExtratoInvalido("O arquivo não parece um extrato do PGDAS-D (falta o título \"Extrato do Simples Nacional\").");
  const cnpj = t.match(/CNPJ Básico:\s*([\d.]{10})/);
  const pa = t.match(/Período de Apuração \(PA\):\s*(\d{2}\/\d{4})/);
  const rpa = t.match(new RegExp(String.raw`Receita Bruta do PA \(RPA\)[^\n]*?${NUM}\s+${NUM}\s+${NUM}`));
  const rbt = t.match(new RegExp(String.raw`\(RBT12\)[^\n]*?${NUM}\s+${NUM}\s+${NUM}`)) ?? t.match(new RegExp(String.raw`doze meses anteriores ao PA\s+${NUM}\s+${NUM}\s+${NUM}`));
  if (!cnpj || !pa || !rpa) throw new ExtratoInvalido("Não achei no extrato o CNPJ, o período de apuração ou a receita do PA.");
  const periodo = comp(pa[1]!);
  const interno = pares(entre(t, /2\.2\.1\)\s*Mercado Interno/, /2\.2\.2\)/));
  const externo = pares(entre(t, /2\.2\.2\)\s*Mercado Externo/, /2\.3\)/));
  const folha = pares(entre(t, /2\.3\)\s*Folha de Salários/, /2\.4\)/));
  if (interno.size === 0) throw new ExtratoInvalido("Não achei as receitas brutas anteriores (item 2.2.1) no extrato.");
  const meses = [...new Set([...interno.keys(), ...externo.keys()])].sort();
  const receitas = meses.map((c) => ({ competencia: c, receita: lerValor(interno.get(c) ?? "0").plus(lerValor(externo.get(c) ?? "0")).toFixed(2) }));
  receitas.push({ competencia: periodo, receita: valor(rpa[3]!) });
  const total = t.match(new RegExp(String.raw`Principal\s+${NUM}`));
  return {
    cnpjBasico: cnpj[1]!.replace(/\D/g, ""),
    nome: t.match(/Nome Empresarial:\s*([^\n]+?)\s*(?:\n|Data de Abertura)/)?.[1]?.trim() ?? null,
    periodo,
    receitaDoPeriodo: valor(rpa[3]!),
    rbt12: rbt ? valor(rbt[3]!) : "0.00",
    receitas,
    folhas: [...folha.entries()].sort().map(([competencia, f]) => ({ competencia, folha: f })),
    totalDas: total ? valor(total[1]!) : null,
  };
}
