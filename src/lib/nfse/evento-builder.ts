import { dataHoraBrasilia, el, esc, grupo } from "./xml";
import { NS_NFSE, VERSAO_DPS, VER_APLIC } from "./dps-builder";

/**
 * Pedido de registro de evento (pedRegEvento v1.01): cancelamento (e101101).
 * A substituição no padrão nacional é feita emitindo uma nova DPS com o grupo <subst>; a Sefin
 * registra o evento 105102 sozinha. Id = "PRE" + chave(50) + tipo(6) (TSIdPedRefEvt, 59 posições).
 */
export const TIPO_CANCELAMENTO = "101101";

/** Chave de 50 posições: a antiga (código numérico de 9) ou a do release 3 da NT 009 (série da DPS + código alfanumérico de 4). */
export function chaveValida(chave: string): boolean {
  return /^[0-9]{6}[0-9A-Z]{14}[0-9]{30}$/.test(chave) || /^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/.test(chave);
}
export type CodigoCancelamento = "1" | "2" | "9"; // erro na emissão · serviço não prestado · outros

export function montarPedidoCancelamento(a: {
  ambiente: "restrita" | "producao";
  cnpjAutor: string;
  /** Pedido feito por pessoa física (e-CPF do procurador ou do responsável): vai CPFAutor no lugar do CNPJAutor. */
  cpfAutor?: string | null;
  chaveAcesso: string;
  codigoMotivo: CodigoCancelamento;
  motivo: string;
  em: Date;
  versao?: "1.00" | "1.01" | "1.02";
}): { xml: string; id: string } {
  if (!chaveValida(a.chaveAcesso)) throw new Error("chave de acesso inválida");
  const motivo = a.motivo.trim();
  if (motivo.length < 15 || motivo.length > 255) throw new Error("motivo precisa ter de 15 a 255 caracteres");
  // A produção já valida o pedido de evento no esquema novo (TSIdPedRegEvt: "PRE" + chave + tipo, sem
  // nPedRegEvento; E1235 em 29/11/2026 com o sufixo 001). Só o atributo versao muda (1.00 ou 1.01, ambos aceitos).
  const id = `PRE${a.chaveAcesso}${TIPO_CANCELAMENTO}`;
  const inf =
    el("tpAmb", a.ambiente === "producao" ? "1" : "2") +
    el("verAplic", VER_APLIC) +
    el("dhEvento", dataHoraBrasilia(a.em)) +
    (a.cpfAutor ? el("CPFAutor", a.cpfAutor) : el("CNPJAutor", a.cnpjAutor)) +
    el("chNFSe", a.chaveAcesso) +
    grupo("e101101", el("xDesc", "Cancelamento de NFS-e") + el("cMotivo", a.codigoMotivo) + el("xMotivo", motivo));
  return {
    xml: `<pedRegEvento xmlns="${NS_NFSE}" versao="${a.versao ?? VERSAO_DPS}"><infPedReg Id="${esc(id)}">${inf}</infPedReg></pedRegEvento>`,
    id,
  };
}

/**
 * Autor do pedido de evento. Pelo esquema, CNPJAutor é a parte interessada (nunca o procurador) e CPFAutor
 * "poderá ser o procurador". Então: procurador pessoa física (e-CPF) assina como ele mesmo (CPFAutor);
 * nos demais casos o autor é a própria empresa (CNPJAutor), mesmo quando o certificado é de outra pessoa.
 * "certificado" força o CPF do certificado (para conferir na produção restrita o que a Sefin aceita).
 */
export function autorDoPedido(a: {
  cnpjEmpresa: string;
  origem?: "empresa" | "responsavel" | "procurador";
  cpfCertificado: string | null;
  forcar?: "empresa" | "certificado";
}): { cnpjAutor: string; cpfAutor: string | null } {
  const usarCpf = a.forcar === "empresa" ? false : a.forcar === "certificado" ? !!a.cpfCertificado : a.origem === "procurador" && !!a.cpfCertificado;
  return { cnpjAutor: a.cnpjEmpresa, cpfAutor: usarCpf ? a.cpfCertificado : null };
}
