import { perfilAtual } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";

/** TEU DAS: o módulo já pode ser liberado; a apuração do Simples entra nas próximas etapas do plano. */
export default async function Das() {
  await perfilAtual();
  return (
    <>
      <div className="cab">
        <div>
          <h1>TEU DAS (Simples Nacional)</h1>
          <p>Apuração do Simples Nacional a partir das notas emitidas, com memória de cálculo e conferência com o PGDAS-D.</p>
        </div>
      </div>
      <div className="cartao">
        <h2>Em preparação</h2>
        <p className="suave">O módulo já está liberado para a sua conta. As telas de cadastro fiscal do Simples, importação do extrato do PGDAS-D e apuração chegam nas próximas etapas.</p>
      </div>
    </>
  );
}
