import { Marca } from "@/components/marca";
import { FormularioEntrar } from "./formulario-entrar";

export const metadata = { title: "Entrar · Teu Emissor" };

export default function Login() {
  const producao = process.env.NFSE_AMBIENTE === "producao";
  return (
    <main className="entrar">
      <section className="entrar-lado">
        <Marca tamanho={56} escuro />
        <div className="entrar-frase">
          <h2>A nota de serviço da tua empresa, emitida <em className="destaque-marca">do jeito certo.</em></h2>
          <p>NFS-e no padrão nacional para empresas do Simples e MEI, com fila, novas tentativas e certificado A1 guardado cifrado.</p>
        </div>
        <div className="entrar-nota" aria-hidden="true">
          <span className="selo autorizada">Autorizada</span>
          <div><span>NFS-e nº</span><strong>1.284</strong></div>
          <div><span>DPS série 900</span><span>nº 1.302</span></div>
          <div><span>Código de tributação</span><span className="codigo">01.07.01</span></div>
          <div><span>Valor do serviço</span><strong>R$ 2.450,00</strong></div>
        </div>
      </section>
      <section className="entrar-caixa">
        {!producao && <span className="entrar-ambiente">Produção restrita · teste, sem valor fiscal</span>}
        <FormularioEntrar />
      </section>
    </main>
  );
}
