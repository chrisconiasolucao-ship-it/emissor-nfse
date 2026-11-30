import { Marca } from "@/components/marca";
import { FormEsqueci } from "./form";

export const metadata = { title: "Esqueci a senha" };

/** Página pública: a pessoa pede um link novo para criar a senha. */
export default function Esqueci() {
  return (
    <main className="entrada">
      <Marca tamanho={48} escuro />
      <FormEsqueci />
    </main>
  );
}
