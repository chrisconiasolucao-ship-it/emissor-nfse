"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigir, podeVer } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { baseUrl, lerNotaParaEnvio } from "@/lib/envio/arquivos";
import { lerEmails, telefoneWhatsApp } from "@/lib/envio/mensagens";
import { enviarEmailDaNota } from "@/lib/envio/enviar-email";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import type { Estado } from "./actions";

const emailSchema = z.object({
  id: z.uuid(),
  para: z.string().trim().max(700),
  mensagem: z.string().trim().max(1000).optional(),
});

/** Guarda no cadastro do tomador o e-mail/telefone digitado, só se o cadastro estiver vazio. */
async function completarTomador(notaId: string, empresaId: string, campo: "email" | "telefone", valor: string) {
  const admin = supabaseAdmin();
  const { data: n } = await admin.from("nota").select("tomador_id").eq("empresa_id", empresaId).eq("id", notaId).maybeSingle();
  if (!n?.tomador_id) return;
  await admin.from("tomador").update({ [campo]: valor }).eq("empresa_id", empresaId).eq("id", n.tomador_id).is(campo, null);
}

/** Envia o DANFSe e o XML por e-mail: pelo Resend com o domínio próprio, se configurado; senão pelo Gmail do escritório (SMTP). */
export async function enviarNotaPorEmail(_: Estado, form: FormData): Promise<Estado> {
  const p = emailSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { erro: "Dados do envio inválidos." };
  const perfil = await perfilAtual();
  const nota = await lerNotaParaEnvio(await supabaseServidor(), p.data.id); // RLS: só vê a nota quem pode
  if (!nota) return { erro: "Nota não encontrada." };
  exigir(podeVer(perfil, nota.empresa_id));
  if (nota.situacao !== "autorizada") return { erro: "Só nota autorizada pode ser enviada ao tomador." };

  const lidos = lerEmails(p.data.para);
  if ("erro" in lidos) return { erro: lidos.erro };

  const r = await enviarEmailDaNota(supabaseAdmin(), nota, lidos.emails, { base: baseUrl(await headers()), mensagem: p.data.mensagem, criadoPor: perfil.usuarioId });
  if ("erro" in r) {
    revalidatePath(`/notas/${nota.id}`);
    return { erro: r.erro };
  }
  if (lidos.emails.length === 1) await completarTomador(nota.id, nota.empresa_id, "email", lidos.emails[0]!);
  revalidatePath(`/notas/${nota.id}`);
  return { ok: true, mensagem: `E-mail enviado para ${lidos.emails.join(", ")} com o PDF e o XML.` };
}

/** Registra que o WhatsApp foi aberto com o link da nota (não dá para saber se a pessoa apertou enviar). */
export async function registrarWhatsApp(id: string, envioId: string, telefone: string): Promise<void> {
  const tel = telefoneWhatsApp(telefone);
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(envioId).success || !tel) return;
  const perfil = await perfilAtual();
  const nota = await lerNotaParaEnvio(await supabaseServidor(), id);
  if (!nota || !podeVer(perfil, nota.empresa_id)) return;
  await supabaseAdmin().from("envio_nota").insert({ id: envioId, empresa_id: nota.empresa_id, nota_id: nota.id, canal: "whatsapp", destinatario: tel, situacao: "link_aberto", criado_por: perfil.usuarioId });
  await completarTomador(nota.id, nota.empresa_id, "telefone", telefone.trim());
  revalidatePath(`/notas/${nota.id}`);
}
