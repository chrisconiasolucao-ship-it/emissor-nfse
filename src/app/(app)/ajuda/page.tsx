import Link from "next/link";
import { perfilAtual } from "@/lib/auth/sessao";
import { novidadesDoPerfil } from "@/lib/novidades/lista";
import { MANUAL_HTML, SUMARIO } from "./conteudo";
import { linkSuporte, SUPORTE_TELEFONE } from "@/lib/suporte";

export const metadata = { title: "Ajuda · Teu Emissor" };

/**
 * Ajuda (pedido do José, 01/12/2026): o vídeo "Primeiros passos" narrado e o manual passo a passo.
 * O vídeo e as telas ficam em /public/ajuda (mesmo site), o que a CSP já permite (default-src 'self').
 * O manual é texto fixo nosso (conteudo.ts), sem nada vindo do usuário.
 */
export default async function Ajuda() {
  const perfil = await perfilAtual();
  const novidades = novidadesDoPerfil(perfil, null);
  return (
    <div className="ajuda">
      <div className="cab">
        <div>
          <h1>Ajuda: manual e vídeo</h1>
          <p>Aprenda o passo a passo do Teu Emissor, do pedido de acesso até a nota emitida, e de cada função nova.</p>
        </div>
      </div>

      <section className="cartao suporte-cartao" style={{ marginBottom: 18 }} aria-labelledby="t-suporte-topo">
        <div>
          <h2 id="t-suporte-topo" style={{ margin: 0 }}>Precisa de ajuda? Fale com o suporte</h2>
          <p className="suave" style={{ margin: "4px 0 0" }}>Não achou a resposta no manual? Chame o suporte do Teu Emissor no WhatsApp: <b>{SUPORTE_TELEFONE}</b>.</p>
        </div>
        <a className="botao" href={linkSuporte()} target="_blank" rel="noopener noreferrer">Chamar no WhatsApp</a>
      </section>

      {novidades.length > 0 && (
        <section className="cartao" style={{ marginBottom: 18 }} id="novidades">
          <h2 style={{ marginTop: 0 }}>Novidades</h2>
          <div className="novidades-lista">
            {novidades.map((n) => (
              <div key={n.id} className="novidade">
                <span className="novidade-icone" aria-hidden="true">{n.icone}</span>
                <div>
                  <h3>{n.titulo} <span className="novidade-dia">{`${n.data.slice(8, 10)}/${n.data.slice(5, 7)}/${n.data.slice(0, 4)}`}</span></h3>
                  <p>{n.texto.split("**").map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</p>
                  <div className="acoes"><Link href={n.link} className="botao">Acessar</Link><a href={`#${n.ajuda}`} className="botao secundario">Ver o passo a passo</a></div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="cartao">
        <h2 style={{ marginTop: 0 }}>Vídeo: primeiros passos</h2>
        <p className="suave">Cerca de 8 minutos, com narração e legendas. As telas usam dados fictícios.</p>
        <video className="ajuda-video" controls preload="metadata" poster="/ajuda/primeiros-passos.jpg" playsInline>
          <source src="/ajuda/primeiros-passos.mp4" type="video/mp4" />
          Seu navegador não conseguiu abrir o vídeo. <a href="/ajuda/primeiros-passos.mp4">Baixe o vídeo aqui</a>.
        </video>
      </section>

      <section className="cartao" style={{ marginTop: 18 }}>
        <h2 style={{ marginTop: 0 }}>Manual passo a passo</h2>
        <nav aria-label="Partes do manual">
          <ul className="ajuda-sumario">
            {SUMARIO.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.titulo}</a></li>)}
          </ul>
        </nav>
      </section>

      <article className="cartao ajuda-manual" style={{ marginTop: 18 }} dangerouslySetInnerHTML={{ __html: MANUAL_HTML }} />
    </div>
  );
}
