import { Marca } from "@/components/marca";
import { FormularioEntrar } from "./formulario-entrar";

export const metadata = { title: "Entrar · Teu Emissor" };

export default function Login() {
  const producao = process.env.NFSE_AMBIENTE === "producao";
  return (
    <main className="entrar">
      <section className="entrar-lado">
        <div className="entrar-destaque">
          <Marca tamanho={112} escuro />
          <p className="entrar-lema">
            <span>Teu emissor.</span> <span>Tua rotina.</span> <span className="destaque-marca">Tua liberdade.</span>
          </p>
        </div>
      </section>
      <section className="entrar-caixa">
        {!producao && <span className="entrar-ambiente">Produção restrita · teste, sem valor fiscal</span>}
        <FormularioEntrar />
      </section>
    </main>
  );
}
