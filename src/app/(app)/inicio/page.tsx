import Link from "next/link";
import { redirect } from "next/navigation";
import { perfilAtual } from "@/lib/auth/sessao";
import { MODULOS, infoModulo, type Modulo } from "@/lib/modulos";
import { linkSuporte } from "@/lib/suporte";

export const dynamic = "force-dynamic";

/** Tela de entrada: os módulos do produto, com os liberados para a conta prontos para abrir. */
export default async function Inicio({ searchParams }: { searchParams: Promise<{ sem?: string }> }) {
  const perfil = await perfilAtual();
  const { sem } = await searchParams;
  const tem = new Set<Modulo>(perfil.modulos ?? ["emissor"]);
  // só o TEU BUSCA ADN: a entrada é a trilha de primeiros passos (ela mesma explica o que não está liberado)
  if (tem.size === 1 && tem.has("busca")) redirect(sem ? `/comecar?sem=${encodeURIComponent(sem)}` : "/comecar");
  const negado = MODULOS.find((m) => m.id === sem && !tem.has(m.id));
  return (
    <>
      <div className="cab">
        <div>
          <h1>Escolha o módulo</h1>
          <p>Os módulos usam as mesmas empresas e as mesmas notas. Dá para trocar de módulo a qualquer hora pelo topo do menu.</p>
        </div>
      </div>
      {negado && <div className="msg alerta" role="status">O {infoModulo(negado.id).nome} não está liberado para a sua conta. <a href={linkSuporte(`Olá! Quero liberar o ${infoModulo(negado.id).nome} na minha conta.`)} target="_blank" rel="noopener noreferrer">Fale com o suporte no WhatsApp</a> para liberar.</div>}
      {tem.size === 0 && <div className="msg alerta" role="status">A sua conta ainda não tem nenhum módulo liberado. <a href={linkSuporte()} target="_blank" rel="noopener noreferrer">Fale com o suporte no WhatsApp</a>.</div>}
      <div className="modulos">
        {MODULOS.map((m) => tem.has(m.id) ? (
          <Link key={m.id} href={m.inicio} className={`cartao modulo-cartao modulo-${m.id}`}>
            <strong>{m.nome}</strong>
            <span>{m.resumo}</span>
            <span className="botao mini">Abrir</span>
          </Link>
        ) : (
          <div key={m.id} className={`cartao modulo-cartao modulo-${m.id} fechado`} aria-disabled="true">
            <strong>{m.nome}</strong>
            <span>{m.resumo}</span>
            <span className="suave">Não liberado para a sua conta</span>
          </div>
        ))}
      </div>
    </>
  );
}
