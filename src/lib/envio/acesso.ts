import { config } from "@/lib/config";
import { enviarPeloResend } from "./resend";
import { enviarPorSmtp, FalhaNoEnvio } from "./smtp";

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type EmailAcesso = { nome: string; link: string; tipo: "convite" | "nova_senha" | "liberado"; validade: string };

/** E-mail com o link para criar a senha: convite (acesso liberado) ou nova senha. */
export function montarEmailAcesso(d: EmailAcesso): { assunto: string; html: string; texto: string } {
  const primeiro = d.nome.trim().split(/\s+/)[0] || "olá";
  const convite = d.tipo === "convite";
  const liberado = d.tipo === "liberado";
  const assunto = convite || liberado ? "Seu acesso ao Teu Emissor foi liberado" : "Crie uma nova senha no Teu Emissor";
  const abertura = liberado
    ? "O seu acesso ao Teu Emissor foi liberado. Entre com o seu e-mail e a senha que você criou no pedido."
    : convite
      ? "O seu acesso ao Teu Emissor foi liberado. Para entrar, crie a sua senha pelo botão abaixo."
      : "Recebemos um pedido para criar uma nova senha de acesso ao Teu Emissor. Use o botão abaixo.";
  const botao = liberado ? "Entrar no Teu Emissor" : convite ? "Criar minha senha" : "Criar nova senha";
  const aviso = liberado ? "Esqueceu a senha? Use Esqueci a senha na tela de entrada." : `O link vale uma vez só, por ${d.validade}. Se ele vencer, peça outro em Esqueci a senha, na tela de entrada.`;
  const texto = [
    `Olá, ${primeiro}!`,
    "",
    abertura,
    "",
    d.link,
    "",
    aviso,
    "",
    "Teu Emissor",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#F5FAF9;font-family:Arial,Helvetica,sans-serif;color:#13294B">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<tr><td>
<p style="font-size:18px;font-weight:bold;margin:0 0 16px">Olá, ${esc(primeiro)}!</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 24px">${esc(abertura)}</p>
<p style="margin:0 0 24px"><a href="${esc(d.link)}" style="display:inline-block;background:#0F7A6C;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px">${botao}</a></p>
<p style="font-size:13px;line-height:1.5;color:#4A5B6E;margin:0 0 8px">${esc(aviso)}</p>
<p style="font-size:12px;line-height:1.5;color:#7A8796;margin:0;word-break:break-all">Se o botão não abrir, copie este endereço no navegador: ${esc(d.link)}</p>
</td></tr></table>
<p style="text-align:center;font-size:12px;color:#7A8796;margin:16px 0 0">Teu Emissor · emissão de NFS-e Nacional</p>
</body></html>`;
  return { assunto, html, texto };
}

/**
 * E-mail do próprio sistema (não de uma empresa): pelo Resend do domínio quando configurado, senão pelo Gmail (SMTP).
 * Devolve null quando nenhum dos dois está configurado.
 */
export async function enviarEmailDoSistema(para: string, m: { assunto: string; html: string; texto: string }, responderPara?: string | null): Promise<string | null> {
  const c = config();
  const pedido = { para: [para], responderPara: responderPara ?? c.EMAIL_ESCRITORIO ?? null, ...m, anexos: [] };
  if (c.RESEND_API_KEY && c.EMAIL_REMETENTE) return enviarPeloResend(c.RESEND_API_KEY, { ...pedido, de: `"Teu Emissor" <${c.EMAIL_REMETENTE}>` });
  if (c.SMTP_USUARIO && c.SMTP_SENHA) {
    return enviarPorSmtp({ host: c.SMTP_HOST, porta: c.SMTP_PORTA, usuario: c.SMTP_USUARIO, senha: c.SMTP_SENHA }, { ...pedido, de: `"Teu Emissor" <${c.SMTP_USUARIO}>` });
  }
  return null;
}

export { FalhaNoEnvio };
