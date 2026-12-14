/**
 * Usuários do escritório (11/12/2026): mais de uma pessoa na mesma conta, como administrador ou operador.
 * Regras puras (sem banco) para a tela Contas e acessos; testadas em tests/unit/usuarios-conta.test.ts.
 */
import { eDono, type Papel, type Perfil } from "./permissoes";

/**
 * Por enquanto só o dono do produto adiciona, troca o papel e desativa usuários de escritório (pedido do
 * José: o sistema ainda não está à venda). Para liberar ao administrador do escritório na própria conta,
 * mude para true e faça a tela dele (as ações já aceitam).
 */
export const ESCRITORIO_GERE_USUARIOS = false;

export const podeGerirUsuariosDaConta = (p: Perfil, contaId: string) =>
  eDono(p) || (ESCRITORIO_GERE_USUARIOS && p.ativo && p.papel === "escritorio_admin" && p.contaId === contaId);

export type PapelEscritorio = Extract<Papel, "escritorio_admin" | "escritorio_operador">;
export const PAPEL_ESCRITORIO: Record<PapelEscritorio, string> = {
  escritorio_admin: "Administrador do escritório",
  escritorio_operador: "Operador do escritório",
};

export type PessoaConta = { usuario_id: string; papel: string; ativo: boolean };
export type Mudanca = { tipo: "papel"; papel: PapelEscritorio } | { tipo: "ativo"; ativo: boolean };

/**
 * Confere se a mudança pode ser feita. Devolve a mensagem de erro, ou null se pode.
 * A conta nunca fica sem um administrador ativo, e ninguém mexe no próprio acesso por aqui.
 */
export function conferirMudanca(quem: string, alvo: PessoaConta, daConta: readonly PessoaConta[], m: Mudanca): string | null {
  if (alvo.usuario_id === quem) return "Você não pode mudar o seu próprio acesso.";
  if (m.tipo === "papel" && !alvo.papel.startsWith("escritorio")) return "Só dá para trocar o papel de quem é do escritório.";
  const adminsAtivos = daConta.filter((u) => u.papel === "escritorio_admin" && u.ativo);
  const eUltimoAdmin = alvo.papel === "escritorio_admin" && alvo.ativo && adminsAtivos.length <= 1;
  const tiraAdmin = (m.tipo === "papel" && m.papel !== "escritorio_admin") || (m.tipo === "ativo" && !m.ativo);
  if (eUltimoAdmin && tiraAdmin) return "A conta precisa de pelo menos um administrador ativo. Coloque outra pessoa como administrador antes.";
  return null;
}
