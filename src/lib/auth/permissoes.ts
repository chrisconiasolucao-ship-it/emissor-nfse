/**
 * Papéis (AT-009, AT-014, AT-026). O banco repete estas regras (RLS e funções security definer);
 * aqui elas servem para esconder botões e recusar cedo, com mensagem clara.
 */
import type { Modulo } from "@/lib/modulos";

export type Papel = "escritorio_admin" | "escritorio_operador" | "cliente_admin" | "cliente_usuario";
/**
 * contaId: o assinante (escritório ou empresário) a que o usuário pertence.
 * empresasDaConta: ids das empresas que o escritório enxerga (só as da conta dele). O servidor usa o
 * cliente admin em várias ações; esta lista impede que um escritório mexa em empresa de outra conta.
 */
export type Perfil = { usuarioId: string; papel: Papel; empresaId: string | null; ativo: boolean; contaId: string; empresasDaConta: readonly string[]; dono?: boolean;
  conta?: { situacao: "teste" | "ativa" | "suspensa" | "encerrada"; cortesiaAte: string | null };
  /** Módulos liberados para a conta hoje (0029). Ausente = só o emissor, como antes dos módulos. */
  modulos?: readonly Modulo[] };

/** A conta tem o módulo? Sem a lista (perfil antigo), vale só o emissor. */
export const temModulo = (p: Perfil, m: Modulo) => (p.modulos ?? ["emissor"]).includes(m);

/** Dono do produto: gerencia as contas (assinantes). Não dá acesso às empresas das outras contas. */
export const eDono = (p: Perfil) => p.ativo && p.dono === true;

export class AcessoNegado extends Error {
  constructor(mensagem = "Você não tem permissão para esta ação.") {
    super(mensagem);
  }
}

export const eEscritorio = (p: Perfil) => p.ativo && (p.papel === "escritorio_admin" || p.papel === "escritorio_operador");

/** Escritório: só empresa da própria conta. Cliente: só a empresa dele. */
export const podeVer = (p: Perfil, empresaId: string) =>
  p.ativo && (eEscritorio(p) ? p.empresasDaConta.includes(empresaId) : p.empresaId === empresaId);

/** Emitir (e tudo que prepara nota: rascunho, planilha, repetir mês, tomadores, serviços): só com o emissor. */
export const podeEmitir = (p: Perfil, empresaId: string) => podeVer(p, empresaId) && temModulo(p, "emissor");

/** Buscar no ADN e baixar em lote: o emissor completo ou o acesso só de busca (TEU BUSCA ADN, 0034). */
export const podeBuscarEBaixar = (p: Perfil, empresaId: string) =>
  podeVer(p, empresaId) && (temModulo(p, "emissor") || temModulo(p, "busca"));

/** Cancelar e substituir: escritório ou admin do cliente, nunca o usuário comum (AT-014). Só com o emissor. */
export const podeCancelarOuSubstituir = (p: Perfil, empresaId: string) =>
  p.ativo && temModulo(p, "emissor") && (eEscritorio(p) ? p.empresasDaConta.includes(empresaId) : p.papel === "cliente_admin" && p.empresaId === empresaId);

/** Certificado, empresa, município: só o escritório. */
export const podeGerirCertificado = (p: Perfil) => eEscritorio(p);
export const podeGerirEmpresas = (p: Perfil) => eEscritorio(p);
/** Mexer numa empresa já cadastrada: escritório, e só se a empresa for da conta dele. */
export const podeGerirEmpresa = (p: Perfil, empresaId: string) => eEscritorio(p) && p.empresasDaConta.includes(empresaId);

/** Usuários: escritório em qualquer empresa; admin do cliente só na sua, só com papéis de cliente (AT-026). */
export function podeCriarUsuario(p: Perfil, empresaId: string | null, papelNovo: Papel): boolean {
  if (!p.ativo) return false;
  if (p.papel === "escritorio_admin") return empresaId === null || p.empresasDaConta.includes(empresaId);
  if (p.papel === "cliente_admin") {
    return empresaId !== null && empresaId === p.empresaId && (papelNovo === "cliente_admin" || papelNovo === "cliente_usuario");
  }
  return false;
}

export function exigir(condicao: boolean, mensagem?: string): void {
  if (!condicao) throw new AcessoNegado(mensagem);
}

/** Mesma regra do banco (app.conta_pode_emitir): ativa, ou cortesia dentro da data. hoje = AAAA-MM-DD em Brasília. */
export function contaEmite(p: Perfil, hoje: string): boolean {
  if (!p.conta) return true;
  return p.conta.situacao === "ativa" || (p.conta.situacao === "teste" && (p.conta.cortesiaAte === null || p.conta.cortesiaAte >= hoje));
}
