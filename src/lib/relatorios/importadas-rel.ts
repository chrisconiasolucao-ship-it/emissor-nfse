/** NFS-e importadas como os relatórios leem da visão nfse_importada (SQL 0028): situação e tributos do XML. */
export type Importada = {
  id: string;
  empresa_id: string;
  numero_nfse: string | null;
  competencia: string | null;
  valor: number | string | null;
  outra_parte: string | null;
  outra_parte_documento: string | null;
  criado_em: string;
  situacao: "autorizada" | "cancelada" | "substituida" | null;
  emitida_em: string | null;
  cod_municipio: string | null;
  aliquota: number | string | null;
  valor_iss: number | string | null;
  iss_retido: boolean | null;
  ret_inss: number | string | null;
  ret_irrf: number | string | null;
  ret_csll: number | string | null;
  ret_pis: number | string | null;
  ret_cofins: number | string | null;
  lida: boolean | null;
  chave_acesso: string | null;
  /** CBS e IBS lidos do XML (SQL 0039) */
  valor_cbs: number | string | null;
  valor_ibs: number | string | null;
};

export const COLUNAS_IMPORTADA_REL =
  "id, empresa_id, numero_nfse, competencia, valor, outra_parte, outra_parte_documento, criado_em, situacao, emitida_em, cod_municipio, aliquota, valor_iss, iss_retido, ret_inss, ret_irrf, ret_csll, ret_pis, ret_cofins, lida, chave_acesso, valor_cbs, valor_ibs";
