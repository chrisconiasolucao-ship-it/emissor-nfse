"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { ipDe } from "@/lib/auditoria/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type EstadoPedido = { erro?: string; ok?: boolean };

const LIMITE_POR_IP_HORA = 5;

const schema = z.object({
  tipo: z.enum(["escritorio", "empresario"], { message: "escolha escritório ou empresário" }),
  nome_conta: z.string().trim().min(2, "informe o nome do escritório ou da empresa").max(200),
  documento: z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v === "" || v.length === 11 || v.length === 14, "CPF ou CNPJ incompleto")
    .transform((v) => v || null),
  responsavel: z.string().trim().min(2, "informe o seu nome").max(200),
  email: z.email("e-mail inválido").transform((v) => v.trim().toLowerCase()),
  telefone: z.string().trim().min(8, "informe um telefone ou WhatsApp").max(30),
  mensagem: z.string().trim().max(1000).optional().transform((v) => v || null),
  site: z.string().max(0).optional(), // campo escondido: robô preenche, pessoa não
});

/**
 * Pedido de acesso da página pública. Não cria usuário: só guarda o pedido para o dono do produto liberar.
 * A resposta é a mesma para e-mail novo ou repetido, para a página não revelar quem já tem acesso.
 */
export async function pedirAcesso(_: EstadoPedido, form: FormData): Promise<EstadoPedido> {
  const r = schema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const { site, ...d } = r.data;
  void site;
  const ip = ipDe(await headers());
  const admin = supabaseAdmin();
  if (ip) {
    const desde = new Date(Date.now() - 3_600_000).toISOString();
    const { count } = await admin.from("pedido_acesso").select("id", { count: "exact", head: true }).eq("ip", ip).gte("criado_em", desde);
    if ((count ?? 0) >= LIMITE_POR_IP_HORA) return { erro: "Muitos pedidos seguidos deste endereço. Tente de novo daqui a uma hora." };
  }
  const { error } = await admin.from("pedido_acesso").insert({ ...d, ip });
  // 23505: já existe pedido pendente com este e-mail; para a pessoa, o resultado é o mesmo
  if (error && error.code !== "23505") return { erro: "Não foi possível registrar o pedido agora. Tente de novo em alguns minutos." };
  return { ok: true };
}
