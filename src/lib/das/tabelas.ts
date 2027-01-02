/**
 * Tabelas do Simples Nacional: LC 123/2006, Anexos I a V, na redação da LC 155/2016 (vigentes desde 01/01/2018).
 * Faixa: até (RBT12 máxima), alíquota nominal %, parcela a deduzir R$.
 * Repartição: % de cada tributo dentro da alíquota efetiva, por faixa (soma 100).
 * CONFERIR com o PGDAS-D real antes de liberar a apuração para os clientes (etapa 8 do plano).
 */
export type Anexo = "I" | "II" | "III" | "IV" | "V";
export type Tributo = "IRPJ" | "CSLL" | "COFINS" | "PIS" | "CBS" | "IBS" | "CPP" | "IPI" | "ICMS" | "ISS";

export type Faixa = { ate: number; nominal: string; deduzir: string; reparticao: Partial<Record<Tributo, string>> };

const LIMITES = [180_000, 360_000, 720_000, 1_800_000, 3_600_000, 4_800_000] as const;

function faixas(nominais: string[], deduzir: string[], rep: Partial<Record<Tributo, string>>[]): Faixa[] {
  return LIMITES.map((ate, i) => ({ ate, nominal: nominais[i]!, deduzir: deduzir[i]!, reparticao: rep[i]! }));
}

const I = (irpj: string, csll: string, cofins: string, pis: string, cpp: string, icms: string) => ({ IRPJ: irpj, CSLL: csll, COFINS: cofins, PIS: pis, CPP: cpp, ICMS: icms });
const II = (irpj: string, csll: string, cofins: string, pis: string, cpp: string, ipi: string, icms: string) => ({ IRPJ: irpj, CSLL: csll, COFINS: cofins, PIS: pis, CPP: cpp, IPI: ipi, ICMS: icms });
const III = (irpj: string, csll: string, cofins: string, pis: string, cpp: string, iss: string) => ({ IRPJ: irpj, CSLL: csll, COFINS: cofins, PIS: pis, CPP: cpp, ISS: iss });
const IV = (irpj: string, csll: string, cofins: string, pis: string, iss: string) => ({ IRPJ: irpj, CSLL: csll, COFINS: cofins, PIS: pis, ISS: iss });

export const TABELAS: Record<Anexo, Faixa[]> = {
  // Comércio
  I: faixas(["4.00", "7.30", "9.50", "10.70", "14.30", "19.00"], ["0", "5940", "13860", "22500", "87300", "378000"], [
    I("5.50", "3.50", "12.74", "2.76", "41.50", "34.00"),
    I("5.50", "3.50", "12.74", "2.76", "41.50", "34.00"),
    I("5.50", "3.50", "12.74", "2.76", "42.00", "33.50"),
    I("5.50", "3.50", "12.74", "2.76", "42.00", "33.50"),
    I("5.50", "3.50", "12.74", "2.76", "42.00", "33.50"),
    I("13.50", "10.00", "28.27", "6.13", "42.10", "0"),
  ]),
  // Indústria
  II: faixas(["4.50", "7.80", "10.00", "11.20", "14.70", "30.00"], ["0", "5940", "13860", "22500", "85500", "720000"], [
    II("5.50", "3.50", "11.51", "2.49", "37.50", "7.50", "32.00"),
    II("5.50", "3.50", "11.51", "2.49", "37.50", "7.50", "32.00"),
    II("5.50", "3.50", "11.51", "2.49", "37.50", "7.50", "32.00"),
    II("5.50", "3.50", "11.51", "2.49", "37.50", "7.50", "32.00"),
    II("5.50", "3.50", "11.51", "2.49", "37.50", "7.50", "32.00"),
    II("8.50", "7.50", "20.96", "4.54", "23.50", "35.00", "0"),
  ]),
  // Serviços (e os do Anexo V com fator R >= 28%)
  III: faixas(["6.00", "11.20", "13.50", "16.00", "21.00", "33.00"], ["0", "9360", "17640", "35640", "125640", "648000"], [
    III("4.00", "3.50", "12.82", "2.78", "43.40", "33.50"),
    III("4.00", "3.50", "14.05", "3.05", "43.40", "32.00"),
    III("4.00", "3.50", "13.64", "2.96", "43.40", "32.50"),
    III("4.00", "3.50", "13.64", "2.96", "43.40", "32.50"),
    III("4.00", "3.50", "12.82", "2.78", "43.40", "33.50"),
    III("35.00", "15.00", "16.03", "3.47", "30.50", "0"),
  ]),
  // Serviços com CPP fora do DAS (construção, vigilância, limpeza, advocacia)
  IV: faixas(["4.50", "9.00", "10.20", "14.00", "22.00", "33.00"], ["0", "8100", "12420", "39780", "183780", "828000"], [
    IV("18.80", "15.20", "17.67", "3.83", "44.50"),
    IV("19.80", "15.20", "20.55", "4.45", "40.00"),
    IV("20.80", "15.20", "19.73", "4.27", "40.00"),
    IV("17.80", "19.20", "18.90", "4.10", "40.00"),
    IV("18.80", "19.20", "18.08", "3.92", "40.00"),
    IV("53.50", "21.50", "20.55", "4.45", "0"),
  ]),
  // Serviços intelectuais com fator R < 28%
  V: faixas(["15.50", "18.00", "19.50", "20.50", "23.00", "30.50"], ["0", "4500", "9900", "17100", "62100", "540000"], [
    III("25.00", "15.00", "14.10", "3.05", "28.85", "14.00"),
    III("23.00", "15.00", "14.10", "3.05", "27.85", "17.00"),
    III("24.00", "15.00", "14.92", "3.23", "23.85", "19.00"),
    III("21.00", "15.00", "15.74", "3.41", "23.85", "21.00"),
    III("23.00", "12.50", "14.10", "3.05", "23.85", "23.50"),
    III("35.00", "15.50", "16.44", "3.56", "29.50", "0"),
  ]),
};

/**
 * Tabelas de 2027 e 2028 (LC 214/2025): CBS no lugar de PIS e COFINS e um pouco de IBS. Nas faixas 1 a 5 a alíquota
 * nominal e a dedução não mudam (PIS + COFINS = CBS + IBS), então a alíquota efetiva total é a mesma de 2026;
 * na 6ª faixa a nominal cai 0,1 ponto. Fonte: Mentor Fiscal (revisado em 14/07/2026), cópia das tabelas da lei.
 * CONFERIR com o texto oficial da LC 214/2025 e com o primeiro PGDAS-D de 2027.
 */
const I27 = (irpj: string, csll: string, cbs: string, cpp: string, icms: string, ibs: string) => ({ IRPJ: irpj, CSLL: csll, CBS: cbs, CPP: cpp, ICMS: icms, IBS: ibs });
const II27 = (irpj: string, csll: string, cbs: string, cpp: string, ipi: string, icms: string, ibs: string) => ({ IRPJ: irpj, CSLL: csll, CBS: cbs, CPP: cpp, IPI: ipi, ICMS: icms, IBS: ibs });
const III27 = (irpj: string, csll: string, cbs: string, cpp: string, iss: string, ibs: string) => ({ IRPJ: irpj, CSLL: csll, CBS: cbs, CPP: cpp, ISS: iss, IBS: ibs });
const IV27 = (irpj: string, csll: string, cbs: string, iss: string, ibs: string) => ({ IRPJ: irpj, CSLL: csll, CBS: cbs, ISS: iss, IBS: ibs });

export const TABELAS_2027: Record<Anexo, Faixa[]> = {
  I: faixas(["4.00", "7.30", "9.50", "10.70", "14.30", "18.90"], ["0", "5940", "13860", "22500", "87300", "378000"], [
    I27("5.50", "3.50", "15.33", "41.50", "34.00", "0.17"),
    I27("5.50", "3.50", "15.33", "41.50", "34.00", "0.17"),
    I27("5.50", "3.50", "15.33", "42.00", "33.50", "0.17"),
    I27("5.50", "3.50", "15.33", "42.00", "33.50", "0.17"),
    I27("5.50", "3.50", "15.33", "42.00", "33.50", "0.17"),
    I27("13.58", "10.06", "34.02", "42.34", "0", "0"),
  ]),
  II: faixas(["4.50", "7.80", "10.00", "11.20", "14.70", "29.90"], ["0", "5940", "13860", "22500", "85500", "720000"], [
    II27("5.50", "3.50", "13.85", "37.50", "7.50", "32.00", "0.15"),
    II27("5.50", "3.50", "13.85", "37.50", "7.50", "32.00", "0.15"),
    II27("5.50", "3.50", "13.85", "37.50", "7.50", "32.00", "0.15"),
    II27("5.50", "3.50", "13.85", "37.50", "7.50", "32.00", "0.15"),
    II27("5.50", "3.50", "13.85", "37.50", "7.50", "32.00", "0.15"),
    II27("8.53", "7.53", "25.22", "23.59", "35.13", "0", "0"),
  ]),
  III: faixas(["6.00", "11.20", "13.50", "16.00", "21.00", "32.90"], ["0", "9360", "17640", "35640", "125640", "648000"], [
    III27("4.00", "3.50", "15.43", "43.40", "33.50", "0.17"),
    III27("4.00", "3.50", "16.91", "43.40", "32.00", "0.19"),
    III27("4.00", "3.50", "16.41", "43.40", "32.50", "0.19"),
    III27("4.00", "3.50", "16.41", "43.40", "32.50", "0.19"),
    III27("4.00", "3.50", "15.43", "43.40", "33.50", "0.17"),
    III27("35.09", "15.04", "19.29", "30.58", "0", "0"),
  ]),
  IV: faixas(["4.50", "9.00", "10.20", "14.00", "22.00", "32.90"], ["0", "8100", "12420", "39780", "183780", "828000"], [
    IV27("18.80", "15.20", "21.26", "44.50", "0.24"),
    IV27("19.80", "15.20", "24.73", "40.00", "0.27"),
    IV27("20.80", "15.20", "23.74", "40.00", "0.26"),
    IV27("17.80", "19.20", "22.75", "40.00", "0.25"),
    IV27("18.80", "19.20", "21.76", "40.00", "0.24"),
    IV27("53.71", "21.59", "24.70", "0", "0"),
  ]),
  V: faixas(["15.50", "18.00", "19.50", "20.50", "23.00", "30.40"], ["0", "4500", "9900", "17100", "62100", "540000"], [
    III27("25.00", "15.00", "16.96", "28.85", "14.00", "0.19"),
    III27("23.00", "15.00", "16.96", "27.85", "17.00", "0.19"),
    III27("24.00", "15.00", "17.95", "23.85", "19.00", "0.20"),
    III27("21.00", "15.00", "18.94", "23.85", "21.00", "0.21"),
    III27("23.00", "12.50", "16.96", "23.85", "23.50", "0.19"),
    III27("35.10", "15.54", "19.78", "29.58", "0", "0"),
  ]),
};

export type Tabelas = Record<Anexo, Faixa[]>;

/** Tabela do período de apuração ("AAAA-MM-01"): de 2027 em diante, a da LC 214/2025. */
export function tabelasDe(competencia: string): Tabelas {
  // Resolução CGSN 200/2026: PA 01 e 02/2027 seguem as tabelas de 2026; CBS/IBS entram no PA 03/2027
  return competencia >= "2027-03-01" ? TABELAS_2027 : TABELAS;
}

/** Teto do Simples (EPP) e sublimite do ICMS/ISS: acima do sublimite, ICMS e ISS são pagos fora do DAS. */
export const TETO = 4_800_000;
export const SUBLIMITE = 3_600_000;
/** Fator R: folha de 12 meses / RBT12 >= 28% leva a atividade do Anexo V para o Anexo III. */
export const FATOR_R_MINIMO = "0.28";
/** Percentual efetivo máximo do ISS dentro do DAS (LC 123, Anexos III a V, nota da 5ª faixa). */
export const ISS_MAXIMO = "5.00";
