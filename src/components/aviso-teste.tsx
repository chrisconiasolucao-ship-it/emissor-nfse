import Link from "next/link";
import { textoDoPrazo } from "@/lib/teste-emissao";

/** Faixa no alto da tela durante os 7 dias grátis da emissão (0049). */
export function AvisoTeste({ ate, dias }: { ate: string; dias: number }) {
  return (
    <div className="aviso-teste" role="status">
      <span><strong>Teste grátis da emissão: {textoDoPrazo(dias)}.</strong> Você emite até {new Date(`${ate}T12:00:00`).toLocaleDateString("pt-BR")}. <Link href="/ajuda#s7">Como emitir a nota</Link></span>
      <Link className="botao mini" href="/planos">Contratar</Link>
    </div>
  );
}
