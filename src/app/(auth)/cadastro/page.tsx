import { FormPedido } from "./form";

export const metadata = { title: "Pedir acesso" };

/** Página pública: a pessoa pede acesso e espera a liberação. */
export default function Cadastro() {
  return (
    <main className="entrada">
      <FormPedido />
    </main>
  );
}
