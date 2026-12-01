import { perfilAtual } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";

/** TEU RAD: o módulo já pode ser liberado; as telas de CBS chegam com o PR do RAD (esta página é trocada por ele). */
export default async function Rad() {
  await perfilAtual();
  return (
    <>
      <div className="cab">
        <div>
          <h1>TEU RAD</h1>
          <p>CBS da Receita: créditos e débitos de cada empresa, conferência com as notas emitidas e recebidas, e DARF.</p>
        </div>
      </div>
      <div className="cartao">
        <h2>Em preparação</h2>
        <p className="suave">O módulo já está liberado para a sua conta. As telas de consulta de créditos e débitos chegam na próxima etapa.</p>
      </div>
    </>
  );
}
