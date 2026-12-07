import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { baixarBoleto, boletosDaNota, nomeDoBoleto } from "@/lib/boletos/guardar";
import { arquivosDaNota, conteudoDoArquivo, dadosDaNota, segredoDoLink, type NotaParaEnvio } from "./arquivos";
import { criarToken } from "./link";
import { montarEmail, remetente } from "./mensagens";
import { enviarPeloResend } from "./resend";
import { enviarPorSmtp, FalhaNoEnvio } from "./smtp";

/**
 * Envia o DANFSe e o XML da nota por e-mail: pelo Resend com o domínio próprio, se configurado; senão pelo Gmail
 * do escritório (SMTP). Registra o envio em envio_nota. Usado pelo botão da nota e pelo envio automático das
 * notas recorrentes (criadoPor null = sistema). Quem chama já conferiu a permissão.
 */
export async function enviarEmailDaNota(
  admin: SupabaseClient,
  nota: NotaParaEnvio & { documento_id: string | null },
  emails: string[],
  opcoes: { base: string; mensagem?: string | null; criadoPor: string | null },
): Promise<{ ok: true } | { erro: string; registrado?: boolean }> {
  if (nota.situacao !== "autorizada") return { erro: "Só nota autorizada pode ser enviada ao tomador." };
  const c = config();
  const resend = c.RESEND_API_KEY && c.EMAIL_REMETENTE ? { chave: c.RESEND_API_KEY, de: c.EMAIL_REMETENTE } : null;
  const smtp = c.SMTP_USUARIO && c.SMTP_SENHA ? { host: c.SMTP_HOST, porta: c.SMTP_PORTA, usuario: c.SMTP_USUARIO, senha: c.SMTP_SENHA } : null;
  if (!resend && !smtp) {
    return { erro: "O envio por e-mail ainda não foi configurado: cadastre na Vercel RESEND_API_KEY e EMAIL_REMETENTE (domínio próprio) ou SMTP_USUARIO e SMTP_SENHA (Gmail)." };
  }

  // o id do envio vai no link do e-mail: aberturas e downloads ficam ligados a este envio
  const envioId = randomUUID();
  const token = criarToken(nota.id, await segredoDoLink(), new Date(), undefined, envioId);
  const links = { baixar: `${opcoes.base}/n/${token}`, abertura: `${opcoes.base}/n/${token}/aberto` };
  const registrar = (situacao: "enviado" | "falhou", extra: { provedor_id?: string; erro?: string }) =>
    admin.from("envio_nota").insert({ id: envioId, empresa_id: nota.empresa_id, nota_id: nota.id, canal: "email", destinatario: emails.join(", "), situacao, criado_por: opcoes.criadoPor, ...extra });

  try {
    const arquivos = await arquivosDaNota(admin, nota);
    if (!arquivos.some((a) => a.tipo === "danfse")) return { erro: "O DANFSe desta nota ainda não foi gerado. Aguarde alguns instantes e tente de novo." };
    const anexos = await Promise.all(
      arquivos.map(async (a) => ({ nome: a.nome, conteudo: await conteudoDoArquivo(admin, nota, a), tipo: a.tipo === "danfse" ? "application/pdf" : "application/xml" })),
    );
    // boletos ligados à nota (0038) vão junto, conferidos pelo SHA-256
    const boletos = await boletosDaNota(admin, nota);
    for (const [i, b] of boletos.entries()) anexos.push({ nome: nomeDoBoleto(b, i, boletos.length), conteudo: await baixarBoleto(admin, b), tipo: "application/pdf" });
    const { assunto, html, texto } = montarEmail(dadosDaNota(nota), opcoes.mensagem, links, boletos.length);
    const pedido = { para: emails, responderPara: nota.empresa.email || c.EMAIL_ESCRITORIO || smtp?.usuario || null, assunto, html, texto, anexos };
    const id = resend
      ? await enviarPeloResend(resend.chave, { ...pedido, de: remetente(nota.empresa.razao_social, resend.de) })
      : await enviarPorSmtp(smtp!, { ...pedido, de: remetente(nota.empresa.razao_social, smtp!.usuario) });
    await registrar("enviado", { provedor_id: id || undefined });
    return { ok: true };
  } catch (e) {
    const msg = e instanceof FalhaNoEnvio ? e.message : `O e-mail não foi enviado: ${(e as Error).message}`;
    await registrar("falhou", { erro: msg.slice(0, 500) });
    return { erro: msg, registrado: true };
  }
}
