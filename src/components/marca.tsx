/** Marca do produto (José, 30/11/2026): mão com visto em degradê verde→petróleo + "teu / EMISSOR" em azul-marinho.
 *  Símbolo em public/marca/simbolo.png (fundo transparente, recortado da arte do José). */
export const NOME_PRODUTO = "Teu Emissor";

export function Marca({ tamanho = 38, escuro = false }: { tamanho?: number; escuro?: boolean }) {
  return (
    <span className={`marca-produto${escuro ? " escuro" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/marca/simbolo.png" alt="" width={tamanho} height={tamanho} />
      <span className="marca-nome" aria-label={NOME_PRODUTO}><b>teu</b><small>EMISSOR</small></span>
    </span>
  );
}
