/**
 * Dados da obra (grupo serv/obra da DPS). A Receita exige o grupo nos códigos abaixo (E0370) e recusa nos outros
 * (E0372). O esquema pede UMA identificação: cObra (CNO ou CEI) ou o endereço da obra; a inscrição imobiliária é
 * opcional. O CEP da obra precisa ser do município da prestação (E0380).
 */
export const CODIGOS_COM_OBRA: ReadonlySet<string> = new Set([
  "070201", "070202", "070401", "070501", "070502", "070601", "070602", "070701", "070801", "071701", "071901", "141403", "141404",
]);

export const exigeObra = (codigo: string | null | undefined): boolean => CODIGOS_COM_OBRA.has(String(codigo ?? "").replace(/\D/g, ""));

export type EnderecoObra = { cep: string; logradouro: string; numero: string; complemento: string | null; bairro: string };
export type Obra = { inscricaoImobiliaria: string | null } & ({ tipo: "cno"; cno: string } | ({ tipo: "endereco" } & EnderecoObra));

export const FALTA_OBRA = "Este serviço exige os Dados da obra: informe o CNO (ou CEI) ou o endereço da obra.";

const t = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Confere os dados da obra. Tudo vazio → obra null (rascunho pode ficar sem; a emissão cobra depois). */
export function conferirObra(v: unknown): { obra: Obra | null } | { erro: string } {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const inscricaoImobiliaria = t(o.inscricaoImobiliaria) || null;
  if (inscricaoImobiliaria && inscricaoImobiliaria.length > 30) return { erro: "Dados da obra: a inscrição imobiliária tem até 30 caracteres." };
  if (o.tipo === "endereco") {
    const cep = t(o.cep).replace(/\D/g, "");
    const logradouro = t(o.logradouro), numero = t(o.numero), complemento = t(o.complemento) || null, bairro = t(o.bairro);
    if (!cep && !logradouro && !numero && !complemento && !bairro) return inscricaoImobiliaria ? { erro: FALTA_OBRA } : { obra: null };
    if (cep.length !== 8) return { erro: "Dados da obra: informe o CEP com 8 números." };
    if (!logradouro) return { erro: "Dados da obra: informe a rua (logradouro)." };
    if (!bairro) return { erro: "Dados da obra: informe o bairro." };
    if (logradouro.length > 255 || numero.length > 60 || bairro.length > 60 || (complemento?.length ?? 0) > 156) return { erro: "Dados da obra: endereço longo demais (número e bairro têm até 60 caracteres)." };
    return { obra: { tipo: "endereco", cep, logradouro, numero: numero || "S/N", complemento, bairro, inscricaoImobiliaria } };
  }
  const cno = t(o.cno).replace(/\D/g, "");
  if (!cno) return t(o.cno) || inscricaoImobiliaria ? { erro: FALTA_OBRA } : { obra: null };
  if (cno.length !== 12) return { erro: "Dados da obra: o CNO (ou CEI) tem 12 números." };
  return { obra: { tipo: "cno", cno, inscricaoImobiliaria } };
}

/** Obra gravada (coluna jsonb) ou null quando não há ou não está completa. */
export function obraDaLinha(v: unknown): Obra | null {
  const r = conferirObra(v);
  return "obra" in r ? r.obra : null;
}

/** Campos obra_* do formulário (components/campos-obra.tsx). */
export type CamposObraForm = Partial<Record<"obra_tipo" | "obra_cno" | "obra_cep" | "obra_logradouro" | "obra_numero" | "obra_complemento" | "obra_bairro" | "obra_inscricao", FormDataEntryValue | null>>;

export function obraDoFormulario(form: FormData): { obra: Obra | null } | { erro: string } {
  const c = (n: keyof CamposObraForm) => form.get(n);
  return conferirObra({
    tipo: c("obra_tipo"), cno: c("obra_cno"), cep: c("obra_cep"), logradouro: c("obra_logradouro"), numero: c("obra_numero"),
    complemento: c("obra_complemento"), bairro: c("obra_bairro"), inscricaoImobiliaria: c("obra_inscricao"),
  });
}

/**
 * Coluna obra para gravar: só entra quando o código exige (nos outros serviços nem é citada, e o que estiver
 * gravado não vai para a DPS).
 */
export function colunaObra(codigo: string | null | undefined, obra: unknown): { obra?: Obra | null } {
  return exigeObra(codigo) ? { obra: obraDaLinha(obra) } : {};
}

const mascaraCno = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{5})(\d{2})$/, "$1.$2.$3/$4");

export function textoObra(o: Obra): string {
  const base = o.tipo === "cno" ? `CNO/CEI ${mascaraCno(o.cno)}` : [`${o.logradouro}, ${o.numero}`, o.complemento, o.bairro, `CEP ${o.cep.replace(/^(\d{5})/, "$1-")}`].filter(Boolean).join(" · ");
  return o.inscricaoImobiliaria ? `${base} · inscrição imobiliária ${o.inscricaoImobiliaria}` : base;
}
