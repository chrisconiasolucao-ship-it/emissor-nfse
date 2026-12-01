import { MANUAL_HTML, SUMARIO } from "./conteudo";

export const metadata = { title: "Ajuda · Teu Emissor" };

/**
 * Ajuda (pedido do José, 01/12/2026): o vídeo "Primeiros passos" narrado e o manual passo a passo.
 * O vídeo e as telas ficam em /public/ajuda (mesmo site), o que a CSP já permite (default-src 'self').
 * O manual é texto fixo nosso (conteudo.ts), sem nada vindo do usuário.
 */
export default function Ajuda() {
  return (
    <div className="ajuda">
      <div className="cab">
        <div>
          <h1>Ajuda: manual e vídeo</h1>
          <p>Aprenda o passo a passo do Teu Emissor, do pedido de acesso até a nota emitida.</p>
        </div>
      </div>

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
