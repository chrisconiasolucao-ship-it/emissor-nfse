import type { AvisoMensalidade as Aviso } from "@/lib/cobranca/regras";
import { reais } from "@/lib/money";
import { linkSuporte } from "@/lib/suporte";

const data = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");

/** Faixa no alto da tela: mensalidade vencendo, atrasada ou com a emissão parada. */
export function AvisoMensalidade({ aviso: a }: { aviso: Aviso & { tipoCobranca: string; podeVerValor: boolean } }) {
  const dona = a.tipoCobranca === "escritorio" ? "do escritório" : "desta empresa";
  const texto = !a.podeVerValor
    ? "A emissão está parada por mensalidade em atraso. Você continua vendo e baixando as notas. Fale com quem administra a conta."
    : a.tipo === "vence"
      ? `A mensalidade ${dona} no Teu Emissor (${reais(a.valor)}) vence em ${data(a.vencimento)}.`
      : a.tipo === "atrasada"
        ? `A mensalidade ${dona} no Teu Emissor (${reais(a.valor)}) venceu em ${data(a.vencimento)}. O valor com multa e juros aparece na página de pagamento.${a.emiteAte ? ` Pague até ${data(a.emiteAte)} para continuar emitindo.` : ""}`
        : `A emissão está parada: a mensalidade ${dona} (${reais(a.valor)}) venceu em ${data(a.vencimento)}. Você continua vendo e baixando as notas, e a emissão volta sozinha quando o pagamento cair.`;
  return (
    <div className={`msg ${a.tipo === "travada" ? "erro" : "alerta"}`} role="status">
      {texto}{" "}
      {a.link && <a href={a.link} target="_blank" rel="noopener noreferrer">Pagar agora (Pix, boleto ou cartão)</a>}
      {a.tipo === "travada" && <>{a.link ? " · " : ""}<a href={linkSuporte()} target="_blank" rel="noopener noreferrer">Falar com o suporte</a></>}
    </div>
  );
}
