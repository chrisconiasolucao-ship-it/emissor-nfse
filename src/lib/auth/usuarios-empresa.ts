/**
 * Usuários da empresa (22/12/2026): depois de salvo, dá para mudar nome, e-mail, perfil e desativar.
 * Regras puras (sem banco) para Cadastro da empresa › Usuários da empresa; testadas em tests/unit/usuarios-empresa.test.ts.
 */
import { podeCriarUsuario, type Papel, type Perfil } from "./permissoes";

export type PapelCliente = Extract<Papel, "cliente_admin" | "cliente_usuario">;
export const PAPEL_CLIENTE: Record<PapelCliente, string> = {
  cliente_usuario: "Usuário",
  cliente_admin: "Administrador",
};
/** Texto do campo Perfil, ao criar e ao editar. */
export const PAPEL_CLIENTE_DESCRICAO: Record<PapelCliente, string> = {
  cliente_usuario: "Usuário (emite)",
  cliente_admin: "Administrador (emite, cancela, cria usuários)",
};

export type UsuarioEmpresa = { usuario_id: string; empresa_id: string | null; papel: string; ativo: boolean; email: string | null };
export type EdicaoUsuario = { papel: PapelCliente; ativo: boolean; email: string };

/**
 * Confere se quem está logado pode salvar a edição. Devolve a mensagem de erro, ou null se pode.
 * Só usuário de empresa (os do escritório ficam em Contas e acessos). No próprio cadastro só o nome muda,
 * para ninguém se trancar para fora.
 */
export function conferirEdicao(quem: Perfil, alvo: UsuarioEmpresa, novo: EdicaoUsuario): string | null {
  if (!alvo.empresa_id || !alvo.papel.startsWith("cliente")) return "Usuário não encontrado.";
  if (!podeCriarUsuario(quem, alvo.empresa_id, novo.papel)) return "Você não pode mudar este usuário.";
  if (alvo.usuario_id === quem.usuarioId && (novo.papel !== alvo.papel || novo.ativo !== alvo.ativo || novo.email !== (alvo.email ?? "").toLowerCase())) {
    return "No seu próprio cadastro você só pode mudar o nome. Peça ao escritório ou a outro administrador.";
  }
  return null;
}
