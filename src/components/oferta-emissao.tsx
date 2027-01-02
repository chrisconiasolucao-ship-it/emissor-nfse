"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { iniciarTeste } from "@/app/(app)/planos/actions";
import { COOKIE_OFERTA, DIAS_SEM_JANELA } from "@/lib/teste-emissao";
import { Formulario } from "./formulario";

const VANTAGENS = [
  ["Use o que já está aqui", "As empresas e os certificados são os mesmos da busca no ADN."],
  ["Nota pronta para o cliente", "O PDF e o XML vão por e-mail ou por WhatsApp."],
  ["Todo mês sem redigitar", "Repita o mês anterior ou agende as notas que se repetem."],
] as const;

export function BotaoTeste() {
  return (
    <Formulario acao={iniciarTeste} className="form-oferta" botao={<button type="submit" className="botao-oferta">Começar os 7 dias grátis</button>}>{null}</Formulario>
  );
}

function Conteudo({ id }: { id: string }) {
  return (
    <>
      <span className="oferta-selo">7 dias grátis</span>
      <h2 id={id}>Emita as notas das suas empresas aqui também</h2>
      <ul className="oferta-vantagens">{VANTAGENS.map(([t, d]) => <li key={t}><strong>{t}</strong><span>{d}</span></li>)}</ul>
    </>
  );
}

const CONDICAO = "Sem cartão e sem cobrança. Se não contratar, o acesso volta a ser só a busca no ADN.";

/** Propaganda ao entrar, para o escritório que só busca no ADN. Fechou, volta depois de 7 dias (cookie). */
export function JanelaOferta() {
  const [aberta, setAberta] = useState(true);
  const fechar = () => {
    document.cookie = `${COOKIE_OFERTA}=1; path=/; max-age=${DIAS_SEM_JANELA * 86_400}; samesite=lax`;
    setAberta(false);
  };
  useEffect(() => {
    if (!aberta) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", tecla);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", tecla); document.body.style.overflow = ""; };
  }, [aberta]);
  if (!aberta) return null;
  return (
    <div className="janela-fundo">
      <div className="janela oferta" role="dialog" aria-modal="true" aria-labelledby="oferta-titulo">
        <button type="button" className="janela-x" aria-label="Fechar" onClick={fechar} autoFocus>×</button>
        <Conteudo id="oferta-titulo" />
        <div className="oferta-acoes">
          <BotaoTeste />
          <Link className="botao secundario" href="/planos" onClick={fechar}>Ver planos</Link>
        </div>
        <p className="oferta-condicao">{CONDICAO}</p>
      </div>
    </div>
  );
}

/** Cartão fixo em Primeiros passos: oferta do teste ou, depois dele, convite para contratar. */
export function CartaoOferta({ terminouEm, naTelaDePlanos = false }: { terminouEm: string | null; naTelaDePlanos?: boolean }) {
  if (terminouEm) {
    return (
      <section className="oferta oferta-cartao" aria-labelledby="oferta-cartao-titulo">
        <h2 id="oferta-cartao-titulo">O teste da emissão terminou em {new Date(`${terminouEm}T12:00:00`).toLocaleDateString("pt-BR")}</h2>
        <p>As notas que você emitiu continuam nos Relatórios e no Baixar em lote. Contrate um plano para voltar a emitir.</p>
        {!naTelaDePlanos && <div className="oferta-acoes"><Link className="botao botao-oferta" href="/planos">Ver planos e contratar</Link></div>}
      </section>
    );
  }
  return (
    <section className="oferta oferta-cartao" aria-labelledby="oferta-cartao-titulo">
      <Conteudo id="oferta-cartao-titulo" />
      <div className="oferta-acoes"><BotaoTeste />{!naTelaDePlanos && <Link className="botao secundario" href="/planos">Ver planos</Link>}</div>
      <p className="oferta-condicao">{CONDICAO}</p>
    </section>
  );
}
