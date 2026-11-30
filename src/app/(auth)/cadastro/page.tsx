import { Marca } from "@/components/marca";
import { FormPedido } from "./form";

export const metadata = { title: "Pedir acesso" };

/** Página pública: a pessoa pede acesso e espera a liberação. */
export default function Cadastro() {
  return (
    <main className="entrada">
      <Marca tamanho={48} escuro />
      <FormPedido />
    </main>
  );
}
