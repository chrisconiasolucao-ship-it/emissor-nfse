/**
 * Teste grátis da emissão (0049) para a conta que só busca no ADN. Regras puras, sem banco.
 * Datas são AAAA-MM-DD em Brasília; o último dia do teste ainda emite.
 */
import { somarDias } from "@/lib/cobranca/regras";

export const DIAS_TESTE = 7;
/** Quem fecha a janela da oferta só a vê de novo depois destes dias (o cartão em Primeiros passos fica sempre). */
export const DIAS_SEM_JANELA = 7;
export const COOKIE_OFERTA = "teu-oferta-emissao";
/** Folga entre assinar e o 1º vencimento, para dar tempo de pagar. */
const DIAS_PARA_PAGAR = 3;

export type Modulos = readonly { modulo: string; liberado: boolean; ate: string | null }[];
export type SituacaoTeste =
  /** pode ligar o teste */
  | { tipo: "oferta" }
  | { tipo: "testando"; ate: string; dias: number }
  /** teste usado, voltou a só buscar */
  | { tipo: "terminou"; ate: string }
  /** emissão liberada de vez, ou conta que não participa */
  | { tipo: "nenhuma" };

/** testeAte: último dia do teste que a conta já ligou; null = nunca ligou. */
export function situacaoDoTeste(modulos: Modulos, testeAte: string | null, hoje: string): SituacaoTeste {
  const vale = (m: string) => modulos.find((x) => x.modulo === m && x.liberado && (x.ate === null || x.ate >= hoje));
  const emissor = vale("emissor");
  // a data que vale é a do módulo: o dono do produto pode esticar o teste em Contas e acessos
  if (emissor) return testeAte && emissor.ate ? { tipo: "testando", ate: emissor.ate, dias: Math.round((Date.parse(emissor.ate) - Date.parse(hoje)) / 86_400_000) } : { tipo: "nenhuma" };
  if (!vale("busca")) return { tipo: "nenhuma" };
  return testeAte ? { tipo: "terminou", ate: testeAte } : { tipo: "oferta" };
}

/** 1º vencimento de quem assina: o fim do teste, com pelo menos 3 dias para pagar. */
export function vencimentoDaAssinatura(s: SituacaoTeste, hoje: string): string {
  const minimo = somarDias(hoje, DIAS_PARA_PAGAR);
  return s.tipo === "testando" && s.ate > minimo ? s.ate : minimo;
}

export function textoDoPrazo(dias: number): string {
  return dias <= 0 ? "termina hoje" : dias === 1 ? "termina amanhã" : `faltam ${dias} dias`;
}
