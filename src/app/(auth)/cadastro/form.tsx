"use client";

import Link from "next/link";
import { useActionState } from "react";
import { pedirAcesso, type EstadoPedido } from "./actions";

export function FormPedido() {
  const [estado, enviar, pendente] = useActionState<EstadoPedido, FormData>(pedirAcesso, {});
  if (estado.ok) {
    return (
      <div className="cartao">
        <h1 style={{ margin: 0 }}>Pedido recebido</h1>
        <p>Assim que o seu acesso for liberado, você recebe um e-mail e já entra com o seu e-mail e a senha que acabou de criar.</p>
        <Link href="/login">Voltar para a entrada</Link>
      </div>
    );
  }
  return (
    <form action={enviar} className="cartao">
      <h1 style={{ margin: 0 }}>Pedir acesso</h1>
      <p className="suave" style={{ margin: 0 }}>Preencha os dados e crie a sua senha. O acesso é liberado depois de uma conferência rápida.</p>
      <label>Você é
        <select name="tipo" defaultValue="escritorio" required>
          <option value="escritorio">Escritório contábil (emite para várias empresas)</option>
          <option value="empresario">Empresário (emite para a própria empresa)</option>
        </select>
      </label>
      <label>Nome do escritório ou da empresa<input name="nome_conta" required maxLength={200} /></label>
      <label>CNPJ ou CPF (opcional)<input name="documento" inputMode="numeric" maxLength={18} /></label>
      <label>Seu nome<input name="responsavel" required maxLength={200} autoComplete="name" /></label>
      <label>E-mail<input name="email" type="email" required autoComplete="email" /></label>
      <label>Telefone ou WhatsApp<input name="telefone" required maxLength={30} autoComplete="tel" /></label>
      <label>Crie uma senha<input name="senha" type="password" required minLength={8} maxLength={200} autoComplete="new-password" /></label>
      <label>Repita a senha<input name="confirmacao" type="password" required minLength={8} maxLength={200} autoComplete="new-password" /></label>
      <label>Quer contar algo? (opcional)<textarea name="mensagem" maxLength={1000} rows={3} /></label>
      <input type="text" name="site" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px" }} />
      {estado.erro && <div className="msg erro">{estado.erro}</div>}
      <button type="submit" disabled={pendente}>{pendente ? "Enviando…" : "Pedir acesso"}</button>
      <p className="suave" style={{ margin: 0 }}>Já tem acesso? <Link href="/login">Entrar</Link></p>
    </form>
  );
}
