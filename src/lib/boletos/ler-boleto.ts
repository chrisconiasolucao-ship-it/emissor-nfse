import { cnpjValido, cpfValido } from "@/lib/importacao/planilha";

/**
 * Leitura do boleto de cobrança (PDF com texto) para ligar à nota (pedido do José, 07/12/2026).
 * Valor e vencimento saem da linha digitável (padrão FEBRABAN, igual em todos os bancos), conferida pelos
 * dígitos verificadores. O CPF/CNPJ do pagador sai do texto: o do beneficiário (a própria empresa) é ignorado.
 * Boleto escaneado (imagem, sem texto) não tem o que ler: quem chama manda para "conferir".
 */
export type BoletoLido = {
  /** 47 dígitos */
  linhaDigitavel: string;
  /** "123.45" (null quando o boleto não traz valor: valor livre) */
  valor: string | null;
  /** "AAAA-MM-DD" (null quando não traz vencimento) */
  vencimento: string | null;
  /** CPF (11) ou CNPJ (14) do pagador, só dígitos; null quando não achou um só */
  pagador: string | null;
};

const so = (s: string) => s.replace(/\D/g, "");

/** Módulo 10 dos campos da linha digitável. */
export function modulo10(num: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = num.length - 1; i >= 0; i--) {
    let p = (num.charCodeAt(i) - 48) * peso;
    if (p > 9) p = Math.floor(p / 10) + (p % 10);
    soma += p;
    peso = peso === 2 ? 1 : 2;
  }
  const r = soma % 10;
  return r === 0 ? 0 : 10 - r;
}

/** Módulo 11 do dígito geral do código de barras (pesos 2 a 9); 0, 10 e 11 viram 1. */
export function modulo11Barras(num43: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = num43.length - 1; i >= 0; i--) {
    soma += (num43.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const r = 11 - (soma % 11);
  return r === 0 || r === 10 || r === 11 ? 1 : r;
}

/** Código de barras (44) a partir da linha digitável (47). */
export function barrasDaLinha(l: string): string {
  return l.slice(0, 4) + l.slice(32, 33) + l.slice(33, 47) + l.slice(4, 9) + l.slice(10, 20) + l.slice(21, 31);
}

/** Linha digitável (47) a partir do código de barras (44). */
export function linhaDasBarras(b: string): string {
  const c1 = b.slice(0, 4) + b.slice(19, 24);
  const c2 = b.slice(24, 34);
  const c3 = b.slice(34, 44);
  return c1 + modulo10(c1) + c2 + modulo10(c2) + c3 + modulo10(c3) + b.slice(4, 5) + b.slice(5, 19);
}

/** Linha digitável de cobrança com os 3 DVs dos campos e o DV geral certos. */
export function linhaValida(l: string): boolean {
  if (!/^\d{47}$/.test(l)) return false;
  if (modulo10(l.slice(0, 9)) !== Number(l[9])) return false;
  if (modulo10(l.slice(10, 20)) !== Number(l[20])) return false;
  if (modulo10(l.slice(21, 31)) !== Number(l[31])) return false;
  const b = barrasDaLinha(l);
  return modulo11Barras(b.slice(0, 4) + b.slice(5)) === Number(b[4]);
}

const DIA = 86_400_000;
const BASE_ANTIGA = Date.UTC(1997, 9, 7); // fator 0 = 07/10/1997
const BASE_NOVA = Date.UTC(2025, 1, 22); // o fator voltou a 1000 em 22/02/2025

/**
 * Vencimento pelo fator (4 dígitos). Desde 22/02/2025 o fator recomeçou em 1000; o mesmo fator vale para duas
 * datas (25 anos de distância) e fica a mais perto da data de referência (o dia do envio do boleto).
 */
export function vencimentoDoFator(fator: number, referencia = new Date()): string | null {
  if (!fator) return null;
  const antiga = BASE_ANTIGA + fator * DIA;
  const nova = fator >= 1000 ? BASE_NOVA + (fator - 1000) * DIA : Number.NaN;
  const ref = referencia.getTime();
  const escolhida = Number.isNaN(nova) || Math.abs(antiga - ref) < Math.abs(nova - ref) ? antiga : nova;
  return new Date(escolhida).toISOString().slice(0, 10);
}

/** Acha a linha digitável (ou o código de barras) no texto do PDF. */
export function acharLinhaDigitavel(texto: string): string | null {
  const candidatos: string[] = [];
  // formatada: 00190.00009 01234.567890 12345.678901 2 12340000015000 (pontos e espaços variam por banco)
  const formatada = /\d{5}[.\s]?\d{5}\s*\d{5}[.\s]?\d{6}\s*\d{5}[.\s]?\d{6}\s*\d\s*\d{14}/g;
  for (const m of texto.matchAll(formatada)) candidatos.push(so(m[0]));
  // seguida, sem separador (alguns bancos), ou só o código de barras numérico (44)
  for (const m of texto.matchAll(/(?<!\d)\d{47}(?!\d)/g)) candidatos.push(m[0]);
  for (const m of texto.matchAll(/(?<!\d)\d{44}(?!\d)/g)) candidatos.push(linhaDasBarras(m[0]));
  return candidatos.find(linhaValida) ?? null;
}

type DocAchado = { doc: string; pos: number };

/** CPF e CNPJ válidos que aparecem no texto, com a posição. */
function documentosNoTexto(texto: string): DocAchado[] {
  const achados: DocAchado[] = [];
  const re = /(?<![\d./-])(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2})(?![\d/-]|\.\d)/g;
  for (const m of texto.matchAll(re)) {
    const d = so(m[1]!);
    if ((d.length === 11 && cpfValido(d)) || (d.length === 14 && cnpjValido(d))) achados.push({ doc: d, pos: m.index! });
  }
  return achados;
}

/**
 * CPF/CNPJ do pagador: tira o da empresa (beneficiário, mesma raiz de CNPJ) e os que aparecem logo depois de
 * "Beneficiário"/"Cedente"/"Sacador". Sobrando um só, é ele; sobrando vários, fica o mais perto de
 * "Pagador"/"Sacado".
 */
export function acharPagador(texto: string, cnpjEmpresa: string): string | null {
  const raiz = so(cnpjEmpresa).slice(0, 8);
  const rotulos = [...texto.matchAll(/benefici[aá]rio|cedente|sacador|avalista|pagador|sacado/gi)].map((m) => ({ pos: m.index!, pagador: /pagador|sacado/i.test(m[0]) && !/sacador/i.test(m[0]) }));
  const outros = documentosNoTexto(texto).filter((d) => !(d.doc.length === 14 && d.doc.slice(0, 8) === raiz));
  // rótulo mais próximo antes do documento (até 200 caracteres) diz de quem ele é
  const dono = (d: DocAchado) => {
    const antes = rotulos.filter((r) => r.pos <= d.pos && d.pos - r.pos <= 200);
    return antes.length ? (antes[antes.length - 1]!.pagador ? "pagador" : "outro") : "?";
  };
  const doPagador = [...new Set(outros.filter((d) => dono(d) === "pagador").map((d) => d.doc))];
  if (doPagador.length === 1) return doPagador[0]!;
  const semOutro = [...new Set(outros.filter((d) => dono(d) !== "outro").map((d) => d.doc))];
  if (semOutro.length === 1) return semOutro[0]!;
  const todos = [...new Set(outros.map((d) => d.doc))];
  return todos.length === 1 ? todos[0]! : null;
}

export class BoletoIlegivel extends Error {}

/** Lê o boleto a partir do texto do PDF. Sem linha digitável válida, lança BoletoIlegivel. */
export function lerBoleto(texto: string, cnpjEmpresa: string, referencia = new Date()): BoletoLido {
  const linha = acharLinhaDigitavel(texto);
  if (!linha) {
    if (!texto.trim()) throw new BoletoIlegivel("o PDF não tem texto (parece escaneado ou foto)");
    if (/(?<!\d)8\d{10}[\s.-]?\d[\s.-]?\d{11}/.test(texto)) throw new BoletoIlegivel("parece uma guia de arrecadação (conta, tributo), não um boleto de cobrança");
    throw new BoletoIlegivel("não achei a linha digitável do boleto");
  }
  const valorCentavos = Number(linha.slice(37, 47));
  return {
    linhaDigitavel: linha,
    valor: valorCentavos ? (valorCentavos / 100).toFixed(2) : null,
    vencimento: vencimentoDoFator(Number(linha.slice(33, 37)), referencia),
    pagador: acharPagador(texto, cnpjEmpresa),
  };
}

/** Linha digitável no formato impresso. */
export function linhaFormatada(l: string): string {
  return `${l.slice(0, 5)}.${l.slice(5, 10)} ${l.slice(10, 15)}.${l.slice(15, 21)} ${l.slice(21, 26)}.${l.slice(26, 32)} ${l[32]} ${l.slice(33)}`;
}
