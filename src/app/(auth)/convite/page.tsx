import { Marca } from "@/components/marca";
import { FormSenha } from "./form";

/** Link do convite (ou de nova senha): a pessoa cria a própria senha e já entra. */
export default async function Convite({ searchParams }: { searchParams: Promise<{ token?: string; tipo?: string }> }) {
  const p = await searchParams;
  const tipo = p.tipo === "recovery" ? "recovery" : "invite";
  return (
    <main className="entrada">
      <Marca tamanho={48} escuro />
      {p.token ? <FormSenha token={p.token} tipo={tipo} /> : (
        <div className="cartao"><p>Link incompleto. Abra de novo o link que você recebeu, ou peça um novo para quem liberou o seu acesso.</p></div>
      )}
    </main>
  );
}
