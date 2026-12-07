"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigir, podeEmitir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { receberBoleto, type Destino, type Recebido } from "@/lib/boletos/guardar";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import type { Estado } from "../notas/actions";

const competencia = z.string().regex(/^\d{4}-\d{2}$/, "escolha o mês (competência)").transform((v) => `${v}-01`);

/** Destino do "Anexar boleto": confere com a sessão (RLS) que a nota ou o agendamento é da empresa. */
async function lerDestino(empresaId: string, tipo: unknown, id: unknown): Promise<Destino | null | { erro: string }> {
  if (!tipo && !id) return null;
  const t = z.enum(["recorrencia", "nota"]).safeParse(tipo);
  const i = z.uuid().safeParse(id);
  if (!t.success || !i.success) return { erro: "Destino do boleto inválido." };
  const db = await supabaseServidor();
  const { data } = await db.from(t.data === "nota" ? "nota" : "nota_recorrente").select("id").eq("empresa_id", empresaId).eq("id", i.data).maybeSingle();
  if (!data) return { erro: t.data === "nota" ? "Nota não encontrada nesta empresa." : "Agendamento não encontrado nesta empresa." };
  return { tipo: t.data, id: i.data };
}

/**
 * Recebe UM PDF de boleto (a tela manda um por vez, para caber no limite do envio). Com destino, liga direto à
 * nota ou ao agendamento; sem destino, cruza pelo CPF/CNPJ do pagador e valor na competência escolhida.
 */
export async function enviarBoleto(form: FormData): Promise<Recebido | { erro: string }> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeEmitir(perfil, empresaId));
  const comp = competencia.safeParse(form.get("competencia"));
  if (!comp.success) return { erro: comp.error.issues[0]!.message };
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Escolha o PDF do boleto." };
  const destino = await lerDestino(empresaId, form.get("destino_tipo"), form.get("destino_id"));
  if (destino && "erro" in destino) return destino;
  const { data: emp } = await (await supabaseServidor()).from("empresa").select("cnpj").eq("id", empresaId).maybeSingle();
  if (!emp) return { erro: "Empresa não encontrada." };
  const r = await receberBoleto(supabaseAdmin(), {
    empresaId,
    cnpjEmpresa: String(emp.cnpj),
    bytes: Buffer.from(await arquivo.arrayBuffer()),
    nome: arquivo.name || "boleto.pdf",
    competencia: comp.data,
    destino,
    criadoPor: perfil.usuarioId,
  });
  revalidatePath("/boletos");
  revalidatePath("/agendadas");
  return r;
}

async function lerBoletoDaTela(form: FormData) {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const id = z.uuid().parse(form.get("boleto_id"));
  exigir(podeEmitir(perfil, empresaId));
  const { data } = await (await supabaseServidor()).from("boleto").select("id, competencia, situacao").eq("empresa_id", empresaId).eq("id", id).maybeSingle();
  return { perfil, empresaId, boleto: data };
}

/** "Boletos para conferir": ligar à mão a uma nota ou agendamento (valor "recorrencia:<id>" ou "nota:<id>"). */
export async function ligarBoleto(_: Estado, form: FormData): Promise<Estado> {
  const { empresaId, boleto } = await lerBoletoDaTela(form);
  if (!boleto) return { erro: "Boleto não encontrado." };
  const [tipo, id] = String(form.get("destino") ?? "").split(":");
  const destino = await lerDestino(empresaId, tipo, id);
  if (!destino) return { erro: "Escolha a nota ou o agendamento." };
  if ("erro" in destino) return destino;
  const admin = supabaseAdmin();
  const { error } = await admin
    .from("boleto")
    .update({ situacao: "ligado", motivo: null, recorrencia_id: destino.tipo === "recorrencia" ? destino.id : null, nota_id: destino.tipo === "nota" ? destino.id : null })
    .eq("empresa_id", empresaId)
    .eq("id", boleto.id);
  if (error) return { erro: error.message };
  if (destino.tipo === "recorrencia") await admin.from("nota_recorrente").update({ esperar_boleto: true }).eq("empresa_id", empresaId).eq("id", destino.id);
  revalidatePath("/boletos");
  revalidatePath("/agendadas");
  return { ok: true, mensagem: "Boleto ligado." };
}

/** Descartar (da lista para conferir) ou tirar o boleto da nota: não vai mais no e-mail nem no link. */
export async function descartarBoleto(form: FormData): Promise<void> {
  const { empresaId, boleto } = await lerBoletoDaTela(form);
  if (boleto) {
    await supabaseAdmin().from("boleto").update({ situacao: "descartado" }).eq("empresa_id", empresaId).eq("id", boleto.id);
  }
  revalidatePath("/boletos");
  revalidatePath("/agendadas");
  const nota = form.get("nota_id");
  if (typeof nota === "string" && z.uuid().safeParse(nota).success) revalidatePath(`/notas/${nota}`);
}

/** Liga/desliga a espera do boleto no e-mail automático do agendamento. */
export async function esperarBoleto(form: FormData): Promise<void> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const id = z.uuid().parse(form.get("id"));
  exigir(podeEmitir(perfil, empresaId));
  const { data } = await (await supabaseServidor()).from("nota_recorrente").select("id").eq("empresa_id", empresaId).eq("id", id).maybeSingle();
  if (data) await supabaseAdmin().from("nota_recorrente").update({ esperar_boleto: form.get("esperar") === "sim" }).eq("empresa_id", empresaId).eq("id", id);
  revalidatePath("/agendadas");
}
