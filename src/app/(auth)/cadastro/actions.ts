"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { ipDe } from "@/lib/auditoria/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type EstadoPedido = { erro?: string; ok?: boolean };

const LIMITE_POR_IP_HORA = 5;

const schema = z.object({
  // o tipo da conta (escritório ou empresário) é escolhido pelo dono do produto na liberação
  tipo: z.enum(["escritorio", "empresario"]).default("escritorio"),
  nome_conta: z.string().trim().min(2, "informe o nome do escritório ou da empresa").max(200),
  documento: z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v === "" || v.length === 11 || v.length === 14, "CPF ou CNPJ incompleto")
    .transform((v) => v || null),
  responsavel: z.string().trim().min(2, "informe o seu nome").max(200),
  email: z.email("e-mail inválido").transform((v) => v.trim().toLowerCase()),
  telefone: z.string().trim().min(8, "informe um telefone ou WhatsApp").max(30),
  mensagem: z.string().trim().max(1000).optional().transform((v) => v || null),
  senha: z.string().min(8, "a senha precisa de pelo menos 8 caracteres").max(200),
  confirmacao: z.string(),
  site: z.string().max(0).optional(), // campo escondido: robô preenche, pessoa não
}).refine((d) => d.senha === d.confirmacao, { message: "as duas senhas não são iguais", path: ["confirmacao"] });

/**
 * Pedido de acesso da página pública. A pessoa já cria a senha: o login nasce agora, mas sem conta nem perfil,
 * então não enxerga nada e o login responde "aguardando liberação" até o dono do produto liberar.
 */
export async function pedirAcesso(_: EstadoPedido, form: FormData): Promise<EstadoPedido> {
  const r = schema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const { site, senha, confirmacao, ...d } = r.data;
  void site;
  void confirmacao;
  const ip = ipDe(await headers());
  const admin = supabaseAdmin();
  if (ip) {
    const desde = new Date(Date.now() - 3_600_000).toISOString();
    const { count } = await admin.from("pedido_acesso").select("id", { count: "exact", head: true }).eq("ip", ip).gte("criado_em", desde);
    if ((count ?? 0) >= LIMITE_POR_IP_HORA) return { erro: "Muitos pedidos seguidos deste endereço. Tente de novo daqui a uma hora." };
  }
  const { data: pendente } = await admin.from("pedido_acesso").select("id").eq("email", d.email).eq("situacao", "pendente").maybeSingle();
  if (pendente) return { erro: "Já existe um pedido com este e-mail aguardando liberação. Você recebe um e-mail quando ele for liberado." };
  const u = await admin.auth.admin.createUser({ email: d.email, password: senha, email_confirm: true, user_metadata: { nome: d.responsavel } });
  if (u.error || !u.data.user) {
    if (/already|registered|exists/i.test(u.error?.message ?? "")) return { erro: "Este e-mail já tem cadastro no Teu Emissor. Entre pela tela de entrada." };
    if (/password/i.test(u.error?.message ?? "")) return { erro: "Senha fraca demais. Use pelo menos 8 caracteres, misturando letras e números." };
    return { erro: "Não foi possível registrar o pedido agora. Tente de novo em alguns minutos." };
  }
  const { error } = await admin.from("pedido_acesso").insert({ ...d, ip, usuario_id: u.data.user.id });
  if (error) {
    await admin.auth.admin.deleteUser(u.data.user.id);
    return { erro: "Não foi possível registrar o pedido agora. Tente de novo em alguns minutos." };
  }
  return { ok: true };
}
