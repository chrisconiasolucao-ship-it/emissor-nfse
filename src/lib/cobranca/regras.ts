/**
 * Regras da mensalidade (0045), sem banco nem rede. O banco repete a trava (app.empresa_travada_por_atraso);
 * aqui ela serve para os avisos e para a tela de Cobrança. Datas são AAAA-MM-DD em Brasília.
 */
import { lerValor, reais, type Valor } from "@/lib/money";

export const VALOR_EMPRESA = "49.90";
export const TOLERANCIA_DIAS = 10;
/** Pagamento depois do vencimento (José, 24/12/2026): multa única e juros ao mês, em %. Quem calcula é o Asaas. */
export const MULTA_ATRASO = 2;
export const JUROS_MES = 1;

export type Fatura = { asaas_id: string; situacao: string; valor: string | number; vencimento: string; pago_em: string | null; link: string | null };
export type RegraCobranca = { situacao: string; trava_atraso: boolean; tolerancia_dias: number; prazo_ate: string | null };
/** valor_extra: por empresa acima do limite; só a última faixa tem. */
export type Faixa = { ate_empresas: number; valor: string | number; valor_extra?: string | number | null };
/** O que ficou combinado com o escritório (0046). Mudar a tabela de faixas não mexe aqui. */
export type FaixaContratada = { limite_empresas: number; valor_base: string | number; valor_extra: string | number | null };

const PAGAS = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH", "DUNNING_RECEIVED"]);
const ATRASADAS = new Set(["OVERDUE", "DUNNING_REQUESTED"]);
const ABERTAS = new Set(["PENDING", "AWAITING_RISK_ANALYSIS"]);

export const faturaPaga = (f: Fatura) => PAGAS.has(f.situacao);
export const faturaAtrasada = (f: Fatura) => ATRASADAS.has(f.situacao);

export function rotuloFatura(situacao: string): string {
  if (PAGAS.has(situacao)) return "Paga";
  if (ATRASADAS.has(situacao)) return "Atrasada";
  if (ABERTAS.has(situacao)) return "Em aberto";
  if (situacao === "DELETED") return "Removida";
  if (/REFUND/.test(situacao)) return "Estornada";
  if (/CHARGEBACK/.test(situacao)) return "Contestada no cartão";
  return situacao;
}

export function somarDias(data: string, dias: number): string {
  return new Date(Date.parse(`${data}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

const porVencimento = (a: Fatura, b: Fatura) => a.vencimento.localeCompare(b.vencimento);

/** Atrasada mais antiga, a que conta para a trava. */
export const maisAtrasada = (fs: readonly Fatura[]) => fs.filter(faturaAtrasada).sort(porVencimento)[0] ?? null;

/** Último dia em que ainda emite: vencimento + tolerância, ou o prazo combinado se for maior. */
export function emiteAte(c: RegraCobranca, f: Fatura): string {
  const limite = somarDias(f.vencimento, c.tolerancia_dias);
  return c.prazo_ate && c.prazo_ate > limite ? c.prazo_ate : limite;
}

/** Mesma regra do banco: cobrança valendo, marcada para travar, atrasada além da tolerância e sem prazo combinado. */
export function travada(c: RegraCobranca, fs: readonly Fatura[], hoje: string): boolean {
  const f = maisAtrasada(fs);
  return c.situacao === "ativa" && c.trava_atraso && f !== null && emiteAte(c, f) < hoje;
}

export type AvisoMensalidade = { tipo: "vence" | "atrasada" | "travada"; vencimento: string; emiteAte: string | null; valor: string | number; link: string | null };

/** O que avisar a quem paga: vence em até 5 dias, atrasada (com o último dia para emitir) ou travada. */
export function avisoMensalidade(c: RegraCobranca, fs: readonly Fatura[], hoje: string): AvisoMensalidade | null {
  if (c.situacao !== "ativa") return null;
  const atrasada = maisAtrasada(fs);
  if (atrasada) {
    return { tipo: travada(c, fs, hoje) ? "travada" : "atrasada", vencimento: atrasada.vencimento, emiteAte: c.trava_atraso ? emiteAte(c, atrasada) : null, valor: atrasada.valor, link: atrasada.link };
  }
  const proxima = fs.filter((f) => ABERTAS.has(f.situacao)).sort(porVencimento)[0];
  if (!proxima || proxima.vencimento > somarDias(hoje, 5)) return null;
  return { tipo: "vence", vencimento: proxima.vencimento, emiteAte: null, valor: proxima.valor, link: proxima.link };
}

const emOrdem = (faixas: readonly Faixa[]) => [...faixas].sort((a, b) => a.ate_empresas - b.ate_empresas);

/** Faixa do escritório: a menor que comporta a quantidade; acima da última, ela mesma se cobrar por empresa extra. null = não há. */
export function faixaPara(faixas: readonly Faixa[], empresas: number): Faixa | null {
  const fs = emOrdem(faixas);
  const ultima = fs.at(-1);
  return fs.find((f) => empresas <= f.ate_empresas) ?? (ultima?.valor_extra ? ultima : null);
}

/** "Faixa 2", pela ordem da tabela; null se a tabela mudou e esse limite não existe mais. */
export function numeroDaFaixa(faixas: readonly Faixa[], limite: number): number | null {
  const i = emOrdem(faixas).findIndex((f) => f.ate_empresas === limite);
  return i < 0 ? null : i + 1;
}

export const textoDaFaixa = (f: Faixa, numero: number) =>
  `Faixa ${numero}: até ${f.ate_empresas} ${f.ate_empresas === 1 ? "empresa" : "empresas"}, ${reais(f.valor)}${f.valor_extra ? ` + ${reais(f.valor_extra)} por empresa extra` : ""}`;

/** Valor do mês para essa quantidade: o da faixa mais as empresas extras, se a faixa cobrar por elas. */
export function valorNaFaixa(f: FaixaContratada, empresas: number): Valor {
  const extras = f.valor_extra ? Math.max(0, empresas - f.limite_empresas) : 0;
  return lerValor(f.valor_base).plus(lerValor(f.valor_extra ?? 0).times(extras)).toFixed(2);
}

/** Passou do limite de uma faixa que não cobra por empresa extra: é hora de mudar de faixa. */
export const passouDaFaixa = (f: FaixaContratada, empresas: number) => empresas > f.limite_empresas && !f.valor_extra;

/** 1º vencimento sugerido: o fim da cortesia da conta, se ainda vai chegar; senão, daqui a 7 dias. */
export function vencimentoSugerido(cortesiaAte: string | null, hoje: string): string {
  return cortesiaAte && cortesiaAte >= hoje ? cortesiaAte : somarDias(hoje, 7);
}
