import "server-only";
import { auditar, logSeguranca } from "@/lib/auditoria/audit";
import type { Perfil } from "@/lib/auth/permissoes";
import { config } from "@/lib/config";
import { chaveMestra, cifrarArquivo, cifrarTexto } from "@/lib/crypto/cert-vault";
import type { CertificadoAberto } from "@/lib/crypto/pfx";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type FinalidadeCertificado = "procurador" | "contador";

/**
 * Guarda um certificado da conta (certificado_conta), cifrado como os demais (AT-013).
 * procurador: emite nota por várias empresas. contador: assina os relatórios (0033).
 * O mesmo certificado enviado de novo para a mesma finalidade substitui o anterior e quem usava passa para o novo.
 */
export async function guardarCertificadoConta(
  perfil: Perfil & { email: string | null },
  pfx: Buffer, senha: string, aberto: CertificadoAberto,
  finalidade: FinalidadeCertificado, apelido: string | null, ip: string | null,
): Promise<{ id: string } | { erro: string }> {
  const admin = supabaseAdmin();
  const c = config();
  const chave = chaveMestra(c.CERT_MASTER_KEY);
  const { arquivo: cifrado, meta } = cifrarArquivo(pfx, chave, c.CERT_KEY_VERSION);
  const caminho = `conta/${perfil.contaId}/${finalidade === "contador" ? "contador-" : ""}${aberto.sha256}.pfx.enc`;
  const up = await admin.storage.from("certificados").upload(caminho, cifrado, { contentType: "application/octet-stream", upsert: true });
  if (up.error) return { erro: `Storage: ${up.error.message}` };
  const { data: igual } = await admin.from("certificado_conta").select("id").eq("conta_id", perfil.contaId).eq("sha256", aberto.sha256).eq("finalidade", finalidade).eq("ativo", true);
  const { data: novo, error } = await admin
    .from("certificado_conta")
    .insert({
      conta_id: perfil.contaId,
      apelido,
      finalidade,
      storage_path: caminho,
      pfx_cripto: meta,
      senha_cripto: cifrarTexto(senha, chave, c.CERT_KEY_VERSION),
      sha256: aberto.sha256,
      titular: aberto.titular,
      cnpj_titular: aberto.cnpjTitular,
      cpf_titular: aberto.cpfTitular,
      valido_de: aberto.validoDe.toISOString(),
      valido_ate: aberto.validoAte.toISOString(),
      enviado_por: perfil.usuarioId,
    })
    .select("id")
    .single();
  if (error) return { erro: /finalidade/.test(error.message) ? "Rode antes o SQL 0033 no banco." : error.message };
  for (const v of igual ?? []) {
    if (finalidade === "procurador") await admin.from("empresa").update({ certificado_conta_id: novo.id }).eq("certificado_conta_id", v.id);
    else await admin.from("assinatura_contador").update({ certificado_conta_id: novo.id }).eq("certificado_conta_id", v.id);
    await admin.from("certificado_conta").update({ ativo: false }).eq("id", v.id);
  }
  await logSeguranca(admin, { evento: "envio_certificado", usuarioId: perfil.usuarioId, email: perfil.email, ip, empresaId: null, alvo: `certificado_conta:${novo.id}`, detalhe: { titular: aberto.titular, tipo: finalidade, valido_ate: aberto.validoAte.toISOString() } });
  await auditar(admin, { empresaId: null, acao: "envio_certificado", entidade: "certificado_conta", entidadeId: String(novo.id), depois: { titular: aberto.titular, tipo: finalidade, sha256: aberto.sha256, valido_ate: aberto.validoAte.toISOString() }, quem: perfil.usuarioId, ip });
  return { id: String(novo.id) };
}
