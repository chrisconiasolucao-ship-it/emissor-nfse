"use client";

import { useActionState } from "react";
import { criarSenha, type EstadoConvite } from "./actions";

export function FormSenha({ token, tipo }: { token: string; tipo: "invite" | "recovery" }) {
  const [estado, enviar, pendente] = useActionState<EstadoConvite, FormData>(criarSenha, {});
  return (
    <form action={enviar} className="cartao">
      <h1 style={{ margin: 0 }}>{tipo === "invite" ? "Bem-vindo ao emissor" : "Criar uma senha nova"}</h1>
      <p className="suave" style={{ margin: 0 }}>Escolha a sua senha de acesso. Use pelo menos 8 caracteres.</p>
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="tipo" value={tipo} />
      <label>Senha<input name="senha" type="password" autoComplete="new-password" minLength={8} required /></label>
      <label>Repita a senha<input name="confirmacao" type="password" autoComplete="new-password" minLength={8} required /></label>
      {estado.erro && <div className="msg erro">{estado.erro} <a href="/esqueci">Pedir link novo</a></div>}
      <button type="submit" disabled={pendente}>{pendente ? "Gravando…" : "Criar senha e entrar"}</button>
    </form>
  );
}
