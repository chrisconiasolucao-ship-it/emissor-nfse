import { ErroCadastroDps } from "./dps-builder";
import { unico } from "./ibscbs-sugestao";

/**
 * IBS e CBS do Simples Nacional na DPS (NT 009, Anexo VI v1.04.01).
 *
 * Para o Simples, o grupo IBSCBS passa a ser obrigatório em 2027. A Sefin calcula os valores (vIBSSN, vCBSSN) pela
 * calculadora; o emitente informa o indicador da operação (cIndOp), o CST e a classificação tributária (cClassTrib).
 * O Release 4 (previsto para 24/12/2026) acrescenta regApIBSCBSSN (prestador) e cAtvSN (serviço), que o esquema da
 * restrita de 24/11/2026 ainda não aceita.
 *
 * Modos (variável NFSE_IBSCBS_SIMPLES):
 * - desligado: a DPS sai como hoje, sem nada de IBS/CBS (padrão);
 * - grupo: manda só o grupo IBSCBS (já existe no esquema atual), para testar na restrita;
 * - completo: grupo IBSCBS + regApIBSCBSSN + cAtvSN, quando o esquema do Release 4 estiver no ar.
 */
export type ModoIbsCbs = "desligado" | "grupo" | "completo";
export const MODOS_IBSCBS: readonly ModoIbsCbs[] = ["desligado", "grupo", "completo"];

/** O que vai para a DPS. regApIBSCBSSN e cAtvSN só saem no modo completo. */
export type IbsCbsDps = {
  cIndOp: string;
  cst: string;
  cClassTrib: string;
  regApIBSCBSSN: "1" | "2" | "3" | null;
  cAtvSN: string | null;
};

/** Dados lidos do banco para decidir os códigos da nota. */
export type EntradaIbsCbs = {
  /** 1 = Regime Normal (Lucro Presumido/Real), 2 = MEI, 3 = ME/EPP */
  opSimpNac: 1 | 2 | 3;
  /** empresa.regime_ibscbs_sn */
  regimeIbsCbsSn: 1 | 2 | 3;
  /** empresa.cativ_sn (padrão da empresa) */
  cAtvSnEmpresa?: string | null;
  /** campos do serviço cadastrado, quando a nota veio de um serviço */
  servico?: { cClassTrib?: string | null; cIndOp?: string | null; cAtvSN?: string | null } | null;
  /** correlação oficial vigente para o cTribNac + NBS da nota */
  correlacao: { indOp: string; cClassTrib: string }[];
  /** cClassTrib válidos para NFS-e → CST */
  cstDoCclasstrib: Record<string, string>;
  /** o que a busca na correlação achou, para a mensagem de erro (ajuda a achar a causa) */
  consulta?: string;
};


/**
 * Modo de IBS/CBS para a empresa: no Regime Normal o grupo IBSCBS sai sempre (obrigatório desde 10/2026,
 * Ato Conjunto RFB/CGIBS 4/2026; em 2026 é teste, CBS 0,9% e IBS 0,1%, sem recolhimento para quem informa).
 * No Simples/MEI vale a chave NFSE_IBSCBS_SIMPLES.
 */
export function modoIbsCbsDaEmpresa(modoSimples: ModoIbsCbs | undefined, opSimpNac: 1 | 2 | 3): ModoIbsCbs {
  return opSimpNac === 1 ? "grupo" : (modoSimples ?? "desligado");
}

/**
 * Linhas da correlação oficial (código + NBS → cClassTrib/cIndOp) que valem para a competência.
 * A data de início da tabela é a da versão publicada (a primeira é 07/12/2026), não o início da obrigação:
 * vale a versão mais nova que começou até o fim do mês da competência; competência anterior à primeira
 * versão usa a primeira (a obrigação do regime regular é de 10/2026, antes da tabela sair).
 */
export function correlacaoVigente(
  linhas: { indOp: string; cClassTrib: string; inicioVigencia: string }[],
  competencia: string,
): { indOp: string; cClassTrib: string }[] {
  if (!linhas.length) return [];
  const [a, m] = competencia.slice(0, 7).split("-").map(Number) as [number, number];
  const fimDoMes = `${competencia.slice(0, 7)}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`;
  const datas = [...new Set(linhas.map((l) => l.inicioVigencia.slice(0, 10)))].sort();
  const ate = datas.filter((d) => d <= fimDoMes);
  const versao = ate.length ? ate[ate.length - 1]! : datas[0]!;
  return linhas.filter((l) => l.inicioVigencia.slice(0, 10) === versao).map(({ indOp, cClassTrib }) => ({ indOp, cClassTrib }));
}

/**
 * O que foi escolhido na própria nota (0047) vale mais que o cadastro do serviço. Se a nota trocou a classificação e não
 * tem indicador, o indicador do serviço é da classificação antiga e não serve.
 */
export function comEscolhaDaNota(servico: EntradaIbsCbs["servico"], nota: { cClassTrib: string | null; cIndOp: string | null }): EntradaIbsCbs["servico"] {
  if (!nota.cClassTrib && !nota.cIndOp) return servico;
  const trocou = Boolean(nota.cClassTrib && servico?.cClassTrib && nota.cClassTrib !== servico.cClassTrib);
  return {
    cClassTrib: nota.cClassTrib ?? servico?.cClassTrib ?? null,
    cIndOp: nota.cIndOp ?? (trocou ? null : (servico?.cIndOp ?? null)),
    cAtvSN: servico?.cAtvSN ?? null,
  };
}

/** Decide os códigos de IBS/CBS da nota. null quando desligado. Lança ErroCadastroDps quando falta escolha no cadastro. */
export function resolverIbsCbs(modo: ModoIbsCbs, e: EntradaIbsCbs | null | undefined): IbsCbsDps | null {
  if (modo === "desligado") return null;
  if (!e) throw new ErroCadastroDps("Faltam os dados de IBS/CBS da nota.");
  const validos = e.correlacao.filter((c) => e.cstDoCclasstrib[c.cClassTrib]);

  const cClassTrib = e.servico?.cClassTrib || unico(validos.map((c) => c.cClassTrib));
  if (!cClassTrib) {
    throw new ErroCadastroDps(
      validos.length
        ? "O código NBS deste serviço tem mais de uma classificação do IBS/CBS (cClassTrib). Escolha a classificação no quadro IBS e CBS da nota ou no cadastro do serviço."
        : `Informe a classificação do IBS/CBS (cClassTrib) no quadro IBS e CBS da nota ou no cadastro do serviço: a NBS da nota não tem correlação oficial.${e.consulta ? ` (${e.consulta}${e.correlacao.length ? `; cClassTrib sem CST: ${e.correlacao.map((c) => c.cClassTrib).join(", ")}` : ""})` : ""}`,
    );
  }
  const cst = e.cstDoCclasstrib[cClassTrib];
  if (!cst) throw new ErroCadastroDps(`A classificação ${cClassTrib} não vale para NFS-e. Corrija o cClassTrib no quadro IBS e CBS da nota ou no cadastro do serviço.`);

  const cIndOp = e.servico?.cIndOp || unico(validos.filter((c) => c.cClassTrib === cClassTrib).map((c) => c.indOp));
  if (!cIndOp) throw new ErroCadastroDps("Escolha o indicador da operação do IBS/CBS (cIndOp) no quadro IBS e CBS da nota ou no cadastro do serviço.");

  if (modo === "grupo") return { cIndOp, cst, cClassTrib, regApIBSCBSSN: null, cAtvSN: null };

  if (e.opSimpNac === 1) return { cIndOp, cst, cClassTrib, regApIBSCBSSN: null, cAtvSN: null }; // Regime Normal: sem campos do Simples
  const cAtvSN = e.servico?.cAtvSN || e.cAtvSnEmpresa || null;
  if (!cAtvSN && e.opSimpNac === 3) {
    throw new ErroCadastroDps("Informe o código da atividade do Simples (cAtvSN) no serviço ou no cadastro da empresa.");
  }
  return { cIndOp, cst, cClassTrib, regApIBSCBSSN: e.opSimpNac === 3 ? (String(e.regimeIbsCbsSn) as "1" | "2" | "3") : null, cAtvSN };
}

export { sugerirIbsCbs } from "./ibscbs-sugestao";
