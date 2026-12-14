/**
 * Suporte do Teu Emissor pelo WhatsApp (pedido do José, 07/12/2026): DDD 55, 99922-9619.
 * O link wa.me é só navegação (abre o WhatsApp numa aba nova), não carrega nada no site: a CSP não muda.
 */
export const SUPORTE_WHATSAPP = "5555999229619";
export const SUPORTE_TELEFONE = "(55) 99922-9619";

/** Link do WhatsApp do suporte, com a mensagem inicial já escrita. */
export function linkSuporte(texto = "Olá! Preciso de ajuda com o Teu Emissor."): string {
  return `https://wa.me/${SUPORTE_WHATSAPP}?text=${encodeURIComponent(texto)}`;
}
