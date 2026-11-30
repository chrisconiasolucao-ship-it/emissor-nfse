"use client";

import Link from "next/link";
import { useActionState } from "react";
import { pedirNovaSenha, type EstadoEsqueci } from "./actions";

export function FormEsqueci() {
  const [estado, enviar, pendente] = useActionState<EstadoEsqueci, FormData>(pedirNovaSenha, {});
  if (estado.ok) {
    return (
      <div className="cartao">
        <h1 style={{ margin: 0 }}>Confira o seu e-mail</h1>
        <p>Se este e-mail tem acesso liberado, enviamos agora um link para criar a senha. Ele vale uma vez só, por 24 horas. Olhe também no spam.</p>
        <Link href="/login">Voltar para a entrada</Link>
      </div>
    );
  }
  return (
    <form action={enviar} className="cartao">
      <h1 style={{ margin: 0 }}>Criar uma senha nova</h1>
      <p className="suave" style={{ margin: 0 }}>Esqueceu a senha ou o link venceu? Informe o seu e-mail e mandamos um link novo.</p>
      <label>E-mail<input name="email" type="email" required autoComplete="email" autoFocus /></label>
      {estado.erro && <div className="msg erro">{estado.erro}</div>}
      <button type="submit" disabled={pendente}>{pendente ? "Enviando…" : "Mandar link novo"}</button>
      <p className="suave" style={{ margin: 0 }}><Link href="/login">Voltar para a entrada</Link></p>
    </form>
  );
}
