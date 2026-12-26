import { catalogo, itensDoCodigo } from "@/lib/catalogo";
import { correlacaoVigente } from "@/lib/nfse/ibscbs";
import { unico } from "@/lib/nfse/ibscbs-sugestao";

/**
 * Cadastro que o IBS/CBS do Simples vai exigir na nota (pedido do José, 26/12/2026): o que falta em cada ME/EPP.
 * Mesma regra do envio (resolverIbsCbs, modo completo), mas olhando o cadastro antes de a nota existir.
 * Só avisa: não impede emitir.
 */

/** Início da obrigação para ME/EPP que pagam IBS/CBS pelo Simples: Ato Conjunto RFB/CGIBS 27/2026 (era 01/01/2027). */
export const INICIO_IBSCBS_SIMPLES = "2027-03-01";
export const INICIO_IBSCBS_SIMPLES_BR = INICIO_IBSCBS_SIMPLES.split("-").reverse().join("/");

/** O aviso no painel começa neste dia, sozinho (José, 26/12/2026). */
export const INICIO_AVISO_SIMPLES = "2027-01-04";
/** hoje = AAAA-MM-DD em Brasília. */
export const mostraAvisoSimples = (hoje: string) => hoje >= INICIO_AVISO_SIMPLES;

export type EmpresaSimples = { id: string; cativ_sn: string | null };
export type ServicoSimples = {
  id: string; empresa_id: string; nome: string | null; descricao: string; codigo_tributacao_nacional: string; codigo_nbs: string | null;
  cclasstrib: string | null; cind_op: string | null; cativ_sn: string | null;
};
export type FaltaServico = "nbs" | "classificacao" | "indicador";
export type Pendencia = { faltaAtividade: boolean; servicos: { servico: ServicoSimples; falta: FaltaServico }[] };

export const TEXTO_FALTA: Record<FaltaServico, string> = {
  nbs: "falta a NBS (com ela o sistema procura a classificação sozinho)",
  classificacao: "falta escolher a classificação (cClassTrib)",
  indicador: "falta escolher o indicador da operação (cIndOp)",
};

const limpo = (v: string | null | undefined) => v?.trim() || null;

let porChave: Map<string, { indOp: string; cClassTrib: string; inicioVigencia: string }[]> | undefined;
/** Correlação oficial do código + NBS (a mesma tabela que o worker carrega no banco). */
function correlacaoDe(codigo: string, nbs: string): { indOp: string; cClassTrib: string }[] {
  if (!porChave) {
    const validos = new Set(catalogo.rtcCclasstrib.map(([c]) => c));
    porChave = new Map();
    for (const [item, n, indOp, cClassTrib, inicioVigencia] of catalogo.rtcCorrelacao) {
      if (!validos.has(cClassTrib)) continue;
      const k = `${item}|${n}`;
      porChave.set(k, [...(porChave.get(k) ?? []), { indOp, cClassTrib, inicioVigencia }]);
    }
  }
  return correlacaoVigente(itensDoCodigo(codigo).flatMap((i) => porChave!.get(`${i}|${nbs}`) ?? []), INICIO_IBSCBS_SIMPLES);
}

/** O que falta no serviço para achar a classificação e o indicador; null = nada (preenchido ou automático). */
export function faltaNoServico(s: Pick<ServicoSimples, "codigo_tributacao_nacional" | "codigo_nbs" | "cclasstrib" | "cind_op">): FaltaServico | null {
  const nbs = limpo(s.codigo_nbs);
  const corr = nbs ? correlacaoDe(s.codigo_tributacao_nacional, nbs) : [];
  const cc = limpo(s.cclasstrib) ?? unico(corr.map((c) => c.cClassTrib));
  if (!cc) return nbs ? "classificacao" : "nbs";
  if (limpo(s.cind_op) ?? unico(corr.filter((c) => c.cClassTrib === cc).map((c) => c.indOp))) return null;
  return "indicador";
}

/** Pendências por empresa (só as que têm alguma). `servicos`: os ativos. */
export function pendenciasSimples(empresas: EmpresaSimples[], servicos: ServicoSimples[]): Map<string, Pendencia> {
  const daEmpresa = new Map<string, ServicoSimples[]>();
  for (const s of servicos) daEmpresa.set(s.empresa_id, [...(daEmpresa.get(s.empresa_id) ?? []), s]);
  const r = new Map<string, Pendencia>();
  for (const e of empresas) {
    const lista = daEmpresa.get(e.id) ?? [];
    // a atividade do serviço vale antes da empresa: com todos os serviços preenchidos, a da empresa não faz falta
    const faltaAtividade = !limpo(e.cativ_sn) && (lista.length === 0 || lista.some((s) => !limpo(s.cativ_sn)));
    const comFalta = lista.flatMap((servico) => { const falta = faltaNoServico(servico); return falta ? [{ servico, falta }] : []; });
    if (faltaAtividade || comFalta.length) r.set(e.id, { faltaAtividade, servicos: comFalta });
  }
  return r;
}
