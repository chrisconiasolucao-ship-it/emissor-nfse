"use client";

import { Fragment, useState } from "react";
import { Formulario } from "@/components/formulario";
import { PAPEL_CLIENTE, PAPEL_CLIENTE_DESCRICAO, type PapelCliente } from "@/lib/auth/usuarios-empresa";
import { editarUsuario, reenviarLinkUsuario } from "../actions";

type Usuario = { usuario_id: string; nome: string | null; email: string | null; papel: string; ativo: boolean };

/** Lista de usuários da empresa; o botão Editar abre os dados da pessoa logo abaixo da linha. */
export function UsuariosEmpresa({ usuarios, podeEditar, euMesmo }: { usuarios: Usuario[]; podeEditar: boolean; euMesmo: string }) {
  const [aberto, setAberto] = useState<string | null>(null);
  return (
    <div className="tabela">
      <table>
        <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th><span className="so-leitor">Ações</span></th></tr></thead>
        <tbody>{usuarios.map((u) => {
          const editando = aberto === u.usuario_id;
          const eu = u.usuario_id === euMesmo;
          return (
            <Fragment key={u.usuario_id}>
              <tr>
                <td>{u.nome}</td>
                <td>{u.email}</td>
                <td>{PAPEL_CLIENTE[u.papel as PapelCliente] ?? u.papel}{u.ativo ? "" : " (inativo)"}</td>
                <td className="num">
                  {podeEditar && (
                    <>
                      <button type="button" className="mini secundario" aria-expanded={editando} aria-label={`${editando ? "Fechar" : "Editar"} ${u.nome ?? u.email}`} onClick={() => setAberto(editando ? null : u.usuario_id)}>{editando ? "Fechar" : "Editar"}</button>{" "}
                      {u.ativo && (
                        <Formulario acao={reenviarLinkUsuario} className="em-linha" botao={<button type="submit" className="mini secundario">Enviar link de senha</button>}>
                          <input type="hidden" name="usuario_id" value={u.usuario_id} />
                        </Formulario>
                      )}
                    </>
                  )}
                </td>
              </tr>
              {podeEditar && editando && (
                <tr>
                  <td colSpan={4}>
                    <Formulario acao={editarUsuario} className="grade" botao={<button type="submit">Salvar alterações</button>}>
                      <input type="hidden" name="usuario_id" value={u.usuario_id} />
                      <label>Nome<input name="nome" defaultValue={u.nome ?? ""} required maxLength={200} /></label>
                      {eu ? (
                        <p className="suave largo">Este é o seu próprio cadastro: aqui você muda só o nome.</p>
                      ) : (
                        <>
                          <label>E-mail<input name="email" type="email" defaultValue={u.email ?? ""} required /><span className="suave">É com este e-mail que a pessoa entra.</span></label>
                          {/* key: depois de salvar, o React volta o select ao valor inicial; assim ele nasce de novo com o valor salvo */}
                          <label>Perfil
                            <select key={`p-${u.papel}`} name="papel" defaultValue={u.papel}>
                              {(Object.keys(PAPEL_CLIENTE_DESCRICAO) as PapelCliente[]).map((p) => <option key={p} value={p}>{PAPEL_CLIENTE_DESCRICAO[p]}</option>)}
                            </select>
                          </label>
                          <label>Acesso
                            <select key={`a-${u.ativo}`} name="ativo" defaultValue={u.ativo ? "sim" : "nao"}>
                              <option value="sim">Ativo (entra no sistema)</option>
                              <option value="nao">Desativado (não entra mais)</option>
                            </select>
                          </label>
                        </>
                      )}
                    </Formulario>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}</tbody>
      </table>
    </div>
  );
}
