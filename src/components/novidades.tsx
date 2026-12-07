"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { marcarNovidadesVistas } from "@/lib/novidades/actions";
import type { NovidadeTela } from "@/lib/novidades/lista";

/** **negrito** → <b>; o resto é texto puro (o texto é nosso, da lista no código). */
function Texto({ t }: { t: string }) {
  return <p>{t.split("**").map((parte, i) => (i % 2 ? <b key={i}>{parte}</b> : parte))}</p>;
}

const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Janela de novidades ao entrar: aparece uma vez por usuário; Acessar ou Entendi marcam como vistas. */
export function JanelaNovidades({ novidades }: { novidades: NovidadeTela[] }) {
  const router = useRouter();
  const [aberta, setAberta] = useState(true);
  const [, iniciar] = useTransition();
  const fechar = (para?: string) => {
    setAberta(false);
    iniciar(async () => {
      await marcarNovidadesVistas(novidades.map((n) => n.id));
      if (para) router.push(para);
    });
  };
  useEffect(() => {
    if (!aberta) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", tecla);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", tecla); document.body.style.overflow = ""; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta]);
  if (!aberta || novidades.length === 0) return null;
  return (
    <div className="janela-fundo">
      <div className="janela novidades" role="dialog" aria-modal="true" aria-labelledby="novidades-titulo">
        <div className="janela-cab">
          <div>
            <h2 id="novidades-titulo">Novidades no TEU EMISSOR</h2>
            <p className="suave" style={{ margin: "4px 0 0" }}>O que mudou desde o seu último acesso.</p>
          </div>
          <button type="button" className="janela-x" aria-label="Fechar" onClick={() => fechar()}>×</button>
        </div>
        {novidades.map((n) => (
          <div key={n.id} className="novidade">
            <span className="novidade-icone" aria-hidden="true">{n.icone}</span>
            <div>
              <h3>{n.titulo} <span className="novidade-dia">{dia(n.data)}</span></h3>
              <Texto t={n.texto} />
              <div className="acoes">
                <button type="button" onClick={() => fechar(n.link)}>Acessar</button>
                <button type="button" className="secundario" onClick={() => fechar(`/ajuda#${n.ajuda}`)}>Ver o passo a passo</button>
              </div>
            </div>
          </div>
        ))}
        <div className="janela-pe novidades-pe">
          <span className="suave">Você pode rever as novidades em Ajuda.</span>
          <button type="button" className="secundario" onClick={() => fechar()} autoFocus>Entendi</button>
        </div>
      </div>
    </div>
  );
}
