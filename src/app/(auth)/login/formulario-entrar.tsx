"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { linkSuporte, SUPORTE_TELEFONE } from "@/lib/suporte";

export function FormularioEntrar() {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);

  async function entrar(form: FormData) {
    setPendente(true);
    setErro(null);
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), senha: form.get("senha") }),
    });
    setPendente(false);
    if (r.ok) return router.replace("/");
    const j = (await r.json().catch(() => ({}))) as { erro?: string };
    setErro(j.erro ?? "Não foi possível entrar.");
  }

  return (
    <form action={entrar} className="entrar-form">
      <div>
        <h1>Entrar</h1>
        <p className="suave">Use o e-mail e a senha que você recebeu no convite.</p>
      </div>
      <label>E-mail<input name="email" type="email" autoComplete="username" required autoFocus /></label>
      <label>Senha<input name="senha" type="password" autoComplete="current-password" required /></label>
      {erro && <div className="msg erro" role="alert">{erro}</div>}
      <button type="submit" disabled={pendente}>{pendente ? "Entrando…" : "Entrar"}</button>
      <p className="entrar-rodape">Depois de 3 senhas erradas o acesso fica bloqueado por 15 minutos.</p>
      <p className="suave"><a href="/esqueci">Esqueci a senha</a> · Ainda não tem acesso? <a href="/cadastro">Pedir acesso</a></p>
      <p className="suave">Precisa de ajuda? <a href={linkSuporte()} target="_blank" rel="noopener noreferrer">Suporte no WhatsApp {SUPORTE_TELEFONE}</a></p>
    </form>
  );
}
