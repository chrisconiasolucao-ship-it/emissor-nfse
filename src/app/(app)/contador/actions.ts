"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { auditar, ipDe } from "@/lib/auditoria/audit";
import { eEscritorio, exigir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { guardarCertificadoConta } from "@/lib/crypto/certificado-conta";
import { abrirPfx, CertificadoVencido, exigirValido, SenhaCertificadoInvalida, type CertificadoAberto } from "@/lib/crypto/pfx";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Estado } from "../notas/actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cadastro do contador do escritório (0033): nome, CRC e certificado, uma vez para todas as empresas da conta.
 * Serve só para assinar o faturamento; o certificado de emitir nota continua no cadastro de cada empresa.
 * O certificado pode ser enviado aqui (fica guardado cifrado, como os outros) ou reaproveitado de um procurador.
 */
export async function salvarContador(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(eEscritorio(perfil) && perfil.papel === "escritorio_admin", "Só o administrador do escritório cadastra o contador.");
  const nome = String(form.get("nome") ?? "").trim().slice(0, 120);
  const crc = String(form.get("crc") ?? "").trim().toUpperCase().slice(0, 30);
  if (nome.length < 3) return { erro: "Informe o nome do contador." };
  if (crc.length < 3) return { erro: "Informe o CRC (ex.: RS-094958/O)." };
  const admin = supabaseAdmin();
  const ip = ipDe(await headers());

  let certId = String(form.get("certificado") ?? "");
  const arquivo = form.get("arquivo");
  if (arquivo instanceof File && arquivo.size > 0) {
    if (arquivo.size > 64 * 1024) return { erro: "Arquivo grande demais para um certificado A1 (.pfx)." };
    const pfx = Buffer.from(await arquivo.arrayBuffer());
    const senha = String(form.get("senha") ?? "");
    let aberto: CertificadoAberto;
    try {
      aberto = exigirValido(abrirPfx(pfx, senha));
    } catch (e) {
      if (e instanceof SenhaCertificadoInvalida) return { erro: "A senha não abre este certificado." };
      if (e instanceof CertificadoVencido) return { erro: `Certificado vencido: ${e.message}.` };
      throw e;
    }
    if (!aberto.cpfTitular && !aberto.cnpjTitular) return { erro: "Não achei CPF nem CNPJ neste certificado. Use um certificado ICP-Brasil (de preferência o e-CPF do contador)." };
    const salvo = await guardarCertificadoConta(perfil, pfx, senha, aberto, "contador", `Contador · ${nome}`.slice(0, 80), ip);
    if ("erro" in salvo) return salvo;
    certId = salvo.id;
  } else if (!UUID.test(certId)) {
    const { data: atual } = await admin.from("assinatura_contador").select("certificado_conta_id").eq("conta_id", perfil.contaId).maybeSingle();
    if (!atual) return { erro: "Envie o certificado A1 (.pfx) do contador." };
    certId = String(atual.certificado_conta_id);
  }

  const { data: c } = await admin.from("certificado_conta").select("id, valido_ate").eq("id", certId).eq("conta_id", perfil.contaId).eq("ativo", true).maybeSingle();
  if (!c) return { erro: "Certificado não encontrado nesta conta." };
  if (new Date(c.valido_ate).getTime() <= Date.now()) return { erro: "Este certificado está vencido. Envie o novo." };
  const { error } = await admin.from("assinatura_contador").upsert({ conta_id: perfil.contaId, certificado_conta_id: certId, nome, crc, atualizado_por: perfil.usuarioId, atualizado_em: new Date().toISOString() });
  if (error) return { erro: /assinatura_contador/.test(error.message) ? "Rode antes o SQL 0033 no banco." : error.message };
  await auditar(admin, { empresaId: null, acao: "cadastro_contador", entidade: "assinatura_contador", entidadeId: perfil.contaId, depois: { certificado_conta_id: certId, nome, crc }, quem: perfil.usuarioId, ip });
  revalidatePath("/contador");
  revalidatePath("/relatorios/assinados");
  return { ok: true, mensagem: "Contador salvo. Vale para todas as empresas do escritório: os faturamentos assinados saem com ele." };
}
