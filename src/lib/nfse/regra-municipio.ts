/**
 * Regra de município (Key Decision 2 do brainstorm; Res. CGSN 191/2026; AT-001 a AT-003).
 * - Simples (opSimpNac 2 ou 3) com competência ≥ 2026-11-01 emite no Emissor Nacional mesmo que o
 *   município tenha "Emissor Nacional = Não".
 * - O município precisa estar "Ativo operacional" no painel da RFB.
 * - Regime Normal (opSimpNac 1, desde 17/12/2026): mesma regra; se o município não aceitar a nota de empresa
 *   fora do Simples, a própria Sefin recusa e o motivo aparece na nota.
 * - Competência anterior a 2026-11-01 em município com emissor próprio: permitido (a Sefin Nacional aceita,
 *   ex.: Bagé/RS competência 10/2026 emitida em 04/11/2026). A tela avisa que até 10/2026 o município usava o
 *   sistema da prefeitura (decisão do José, 02/12/2026; antes bloqueava como COMPETENCIA_RETROATIVA).
 */
export const INICIO_OBRIGATORIEDADE_SIMPLES = "2026-11-01";

export type SituacaoMunicipio = {
  codIbge: string;
  nome: string;
  uf: string;
  ativoOperacional: boolean;
  emissorNacional: boolean;
};

export type ResultadoRegra =
  | { permitido: true }
  | { permitido: false; codigo: "MUNICIPIO_DESCONHECIDO" | "MUNICIPIO_INATIVO" | "REGIME_FORA_DO_ESCOPO"; motivo: string };

export function avaliarRegraMunicipio(args: {
  opSimpNac: number;
  competencia: string; // AAAA-MM-01
  municipio: SituacaoMunicipio | null;
}): ResultadoRegra {
  const { opSimpNac, competencia, municipio } = args;
  if (opSimpNac !== 1 && opSimpNac !== 2 && opSimpNac !== 3) {
    return { permitido: false, codigo: "REGIME_FORA_DO_ESCOPO", motivo: "Regime da empresa não reconhecido. Confira o regime no cadastro da empresa." };
  }
  if (!municipio) {
    return {
      permitido: false,
      codigo: "MUNICIPIO_DESCONHECIDO",
      motivo: "Município do prestador não está na tabela de situação dos municípios. Importe o painel da Receita.",
    };
  }
  const nome = `${municipio.nome} (${municipio.uf})`;
  if (!municipio.ativoOperacional) {
    return {
      permitido: false,
      codigo: "MUNICIPIO_INATIVO",
      motivo: `${nome} não está "Ativo operacional" no Emissor Nacional. A nota não foi enviada.`,
    };
  }
  return { permitido: true };
}

/** Aviso (não bloqueia): competência anterior a 11/2026 em município que tinha emissor próprio. */
export function avisoCompetenciaAnterior(competencia: string, municipio: SituacaoMunicipio | null): string | null {
  if (!municipio || municipio.emissorNacional) return null;
  if (competencia.slice(0, 7) >= INICIO_OBRIGATORIEDADE_SIMPLES.slice(0, 7)) return null;
  return `Até 10/2026 ${municipio.nome} (${municipio.uf}) usava o sistema da prefeitura. A nota sai pelo Emissor Nacional (a Receita aceita), mas confira se a prefeitura não espera a nota no sistema dela.`;
}
