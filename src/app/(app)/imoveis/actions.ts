"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Estado } from "@/app/(app)/notas/actions";
import { exigir, podeEmitir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { CODIGOS_LOCACAO, problemasLocacao, parcelasDoForm } from "@/lib/locacao/locacao";
import { dinheiro, lerValor } from "@/lib/money";
import { supabaseServidor } from "@/lib/supabase/server";

const opc = (max = 255) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
const valorOpc = (rotulo: string) =>
  opc(30).refine((v) => {
    if (!v) return true;
    try {
      return lerValor(v).greaterThanOrEqualTo(0);
    } catch {
      return false;
    }
  }, `${rotulo}: valor inválido`).transform((v) => (v ? dinheiro(v) : null));

const imovelSchema = z.object({
  id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  empresa_id: z.uuid(),
  apelido: z.string().trim().min(1, "dê um nome curto ao imóvel").max(120),
  codigo_tributacao_nacional: z.enum(CODIGOS_LOCACAO),
  residencial: z.enum(["sim", "nao"]).transform((v) => v === "sim"),
  tomador_id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  cod_municipio: z.string().regex(/^\d{7}$/, "escolha o município do imóvel na lista"),
  cib: opc(8).transform((v) => (v ? v.replace(/\W/g, "").toUpperCase() : null)),
  inscricao_imobiliaria: opc(30),
  cep: z.string().trim().transform((v) => v.replace(/\D/g, "")).refine((v) => /^\d{8}$/.test(v), "CEP do imóvel com 8 números"),
  logradouro: z.string().trim().min(1, "informe a rua do imóvel").max(255),
  numero: z.string().trim().min(1, "informe o número (ou S/N)").max(60),
  complemento: opc(),
  bairro: opc(),
  copropriedade: z.string().trim().default("100").transform((v) => (v ? v.replace(",", ".") : "100")),
  valor_aluguel: valorOpc("Valor total"),
  dia_vencimento: z.string().trim().optional().transform((v) => (v ? Number(v) : null)).refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 31), "dia do vencimento de 1 a 31"),
  iptu: valorOpc("IPTU"),
  condominio: valorOpc("Condomínio"),
  emolumentos: valorOpc("Emolumentos"),
  redutor_social: valorOpc("Redutor social"),
  outras_valor: valorOpc("Outras parcelas"),
  outras_descricao: opc(150),
});

export async function salvarImovel(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = imovelSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const { id, tomador_id, ...d } = r.data;
  exigir(podeEmitir(perfil, d.empresa_id));
  const redutor = d.residencial ? d.redutor_social : null;
  const problemas = problemasLocacao({
    residencial: d.residencial,
    codMunicipio: d.cod_municipio,
    cib: d.cib,
    endereco: { cep: d.cep, logradouro: d.logradouro, numero: d.numero },
    copropriedade: d.copropriedade,
    // sem valor de costume, as parcelas são conferidas só na nota
    valorTotal: d.valor_aluguel ?? "999999999",
    parcelas: parcelasDoForm({ iptu: d.iptu, emolumentos: d.emolumentos, condominio: d.condominio, redutorSocial: redutor, outrasValor: d.outras_valor, outrasDescricao: d.outras_descricao }),
  });
  if (problemas.length) return { erro: problemas.join(" ") };
  const linha = { ...d, redutor_social: redutor, copropriedade: lerValor(d.copropriedade).toFixed(2), tomador_id: tomador_id ?? null };
  const db = await supabaseServidor();
  const { error } = id ? await db.from("imovel").update(linha).eq("empresa_id", d.empresa_id).eq("id", id) : await db.from("imovel").insert(linha);
  if (error) return { erro: error.message };
  revalidatePath("/imoveis");
  return { ok: true, mensagem: id ? "Imóvel atualizado." : "Imóvel cadastrado." };
}

export async function arquivarImovel(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const id = z.uuid().parse(form.get("id"));
  exigir(podeEmitir(perfil, empresaId));
  const ativo = form.get("ativo") === "true";
  const db = await supabaseServidor();
  const { error } = await db.from("imovel").update({ ativo }).eq("empresa_id", empresaId).eq("id", id);
  if (error) return { erro: error.message };
  revalidatePath("/imoveis");
  return { ok: true, mensagem: ativo ? "Imóvel reativado." : "Imóvel arquivado." };
}
