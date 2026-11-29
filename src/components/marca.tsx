/** Marca do produto: símbolo da mão + "teuemissor" (teu em azul). Arquivo do símbolo em public/marca/simbolo.svg. */
export const NOME_PRODUTO = "Teu Emissor";

export function Marca({ tamanho = 38, escuro = false }: { tamanho?: number; escuro?: boolean }) {
  return (
    <span className={`marca-produto${escuro ? " escuro" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/marca/simbolo.svg" alt="" width={tamanho} height={tamanho} />
      <span className="marca-nome" aria-label={NOME_PRODUTO}><b>teu</b>emissor</span>
    </span>
  );
}
