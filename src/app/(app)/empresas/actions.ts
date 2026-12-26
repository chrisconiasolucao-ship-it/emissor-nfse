"use server";

import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auditar, ipDe, logSeguranca } from "@/lib/auditoria/audit";
import { exigir, temModulo, podeCriarUsuario, podeGerirCertificado, podeGerirEmpresa, podeGerirEmpresas, type Papel } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { catalogo } from "@/lib/catalogo";
import { config } from "@/lib/config";
import { COOKIE_EMPRESA } from "@/lib/empresa-atual";
import { chaveMestra, cifrarArquivo, cifrarTexto } from "@/lib/crypto/cert-vault";
import { abrirPfx, CertificadoVencido, exigirValido, SenhaCertificadoInvalida, type CertificadoAberto } from "@/lib/crypto/pfx";
import { guardarCertificadoConta } from "@/lib/crypto/certificado-conta";
import { procuradorParaEmitir } from "@/lib/empresa/procuradores";
import { LOGO_TAMANHO_MAX, tipoDaImagem } from "@/lib/empresa/logo";
import { abrirTrocaEscritorio, concluirTrocasDaOrigem } from "@/lib/empresa/troca";
import { consultarCnpj, EmpresaForaDoEscopo, sugerirEmpresa, type EmpresaSugerida } from "@/lib/empresa/consulta-cnpj";
import { cnpjValido } from "@/lib/importacao/planilha";
import { REGIMES } from "@/lib/empresa/regime";
import { podeGerirUsuariosDaConta } from "@/lib/auth/usuarios-conta";
import { conferirEdicao, PAPEL_CLIENTE } from "@/lib/auth/usuarios-empresa";
import { entregarLink, linkDeAcesso } from "@/lib/auth/link-acesso";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import type { Estado } from "../notas/actions";

/** "13,45", "13.45" ou "" → número ou null (0 a 99,99%). */
function percentualTributos(nome: string) {
  return z.string().trim().optional()
    .transform((v) => (!v ? null : v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v))
    .refine((v) => v === null || /^\d{1,2}(\.\d{1,2})?$/.test(v), `${nome}: percentual de 0 a 99,99%`)
    .transform((v) => (v === null ? null : Number(v)));
}

const empresaSchema = z.object({
  id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  cnpj: z.string().transform((v) => v.replace(/\D/g, "")).refine(cnpjValido, "CNPJ inválido"),
  razao_social: z.string().trim().min(1, "informe a razão social").max(300),
  nome_fantasia: z.string().trim().max(300).optional().transform((v) => v || null),
  // Simples Nacional (ME/EPP), MEI e, desde 17/12/2026, Regime Normal (Lucro Presumido e Lucro Real)
  regime: z.enum(REGIMES, { message: "escolha o regime da empresa" }),
  inscricao_municipal: z.string().trim().max(30).optional().transform((v) => v || null),
  cod_municipio: z.string().regex(/^\d{7}$/, "escolha o município na lista"),
  email: z.string().trim().max(200).optional().transform((v) => v || null),
  telefone: z.string().trim().max(30).optional().transform((v) => v || null),
  serie_dps: z.string().regex(/^\d{1,5}$/, "série com até 5 dígitos")
    .refine((s) => Number(s) >= 1 && Number(s) <= 49999, "série entre 1 e 49999 (faixa de sistema próprio)").default("900"),
  // pTotTribSN da DPS (ME/EPP): aceita "6", "6,00" ou "6.00"
  aliquota_simples: z.string().trim().optional()
    .transform((v) => (!v ? null : v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v))
    .refine((v) => v === null || (/^\d{1,2}(\.\d{1,2})?$/.test(v)), "alíquota do Simples de 0 a 99,99%")
    .transform((v) => (v === null ? null : Number(v))),
  // Regime Normal: percentuais aproximados de tributos na nota (pTotTrib)
  p_trib_fed: percentualTributos("tributos federais"),
  p_trib_est: percentualTributos("tributos estaduais"),
  p_trib_mun: percentualTributos("tributos municipais"),
  // ISS fixo (sociedade de profissionais): DPS com regEspTrib 6, sem alíquota e sem ISS retido
  regime_iss: z.enum(["normal", "sociedade_profissionais"]).default("normal"),
  // IBS/CBS do Simples (NT 009): regApIBSCBSSN e cAtvSN padrão
  regime_ibscbs_sn: z.coerce.number().int().min(1).max(3).default(1),
  cativ_sn: z.string().trim().optional().transform((v) => v || null)
    .refine((v) => v === null || /^\d{2}$/.test(v), "escolha a atividade do Simples na lista"),
});

export async function salvarEmpresa(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(podeGerirEmpresas(perfil));
  const r = empresaSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const { id, ...campos } = r.data;
  const db = await supabaseServidor();
  if (id) {
    exigir(podeGerirEmpresa(perfil, id));
    const { error } = await db.from("empresa").update(campos).eq("id", id);
    if (error) return { erro: error.code === "23505" ? "Já existe outra empresa com este CNPJ no seu escritório." : error.message };
    await abrirTrocaEscritorio(id);
    revalidatePath(`/empresas/${id}`);
    return { ok: true, mensagem: "Empresa atualizada." };
  }
  // cadastro à mão: o certificado de emitir e buscar no ADN já vem escolhido na mesma tela
  const cert = await certificadoDoCadastro(form, perfil, campos.cnpj);
  if ("erro" in cert) return cert;
  const { data, error } = await db.from("empresa").insert(campos).select("id").single();
  if (error) return { erro: error.code === "23505" ? "Esta empresa já está cadastrada no seu escritório. Procure em Empresas (ou em Empresas › Desativadas)." : error.message };
  await abrirTrocaEscritorio(data.id);
  const vinculo = await vincularCertificadoDoCadastro(data.id, cert, perfil);
  if (vinculo.erro) return { erro: `Empresa cadastrada, mas o certificado não ficou vinculado: ${vinculo.erro}. Abra a empresa em Empresas e escolha o certificado lá.` };
  redirect(`/empresas/${data.id}`);
}

/** Só a atividade do Simples (cAtvSN), direto na tela Simples 2027, sem abrir o cadastro inteiro. */
export async function salvarAtividadeSimples(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const id = z.uuid().safeParse(form.get("empresa_id"));
  if (!id.success) return { erro: "Empresa não encontrada." };
  exigir(podeGerirEmpresa(perfil, id.data));
  const codigo = String(form.get("cativ_sn") ?? "").trim();
  if (!catalogo.rtcAtividadeSn.some(([c]) => c === codigo)) return { erro: "Escolha a atividade na lista." };
  const { error } = await (await supabaseServidor()).from("empresa").update({ cativ_sn: codigo }).eq("id", id.data);
  if (error) return { erro: error.message };
  revalidatePath("/simples-2027");
  revalidatePath(`/empresas/${id.data}`);
  return { ok: true, mensagem: "Atividade salva." };
}

type CertificadoCadastro =
  | { tipo: "nenhum" }
  | { tipo: "procurador"; id: string }
  | { tipo: "empresa" | "responsavel"; pfx: Buffer; senha: string; aberto: CertificadoAberto };

/** Lê e confere a escolha de certificado do cadastro à mão antes de gravar a empresa (nada fica pela metade). */
async function certificadoDoCadastro(form: FormData, perfil: Perfil, cnpj: string): Promise<CertificadoCadastro | { erro: string }> {
  const escolha = String(form.get("cert_escolha") ?? "");
  if (!escolha || escolha === "depois") return { tipo: "nenhum" };
  if (!podeGerirCertificado(perfil)) return { erro: "Só o escritório vincula certificado. Escolha \"Vincular depois\"." };
  if (escolha === "empresa" || escolha === "responsavel") {
    const senha = String(form.get("cert_senha") ?? "");
    const arquivo = form.get("cert_arquivo");
    if (!(arquivo instanceof File) || arquivo.size === 0 || arquivo.size > 64 * 1024) return { erro: "Escolha o arquivo .pfx (A1) do certificado." };
    const pfx = Buffer.from(await arquivo.arrayBuffer());
    const aberto = abrirValido(pfx, senha);
    if ("erro" in aberto) return aberto;
    if (escolha === "empresa") {
      if (!aberto.cnpjTitular) return { erro: "Este certificado é de pessoa física (e-CPF). Escolha \"Certificado do responsável legal ou sócio\"." };
      if (aberto.cnpjTitular.slice(0, 8) !== cnpj.slice(0, 8)) return { erro: `O certificado é do CNPJ ${aberto.cnpjTitular}, não desta empresa. Se for do responsável legal, escolha "Certificado do responsável legal ou sócio".` };
    } else if (!aberto.cpfTitular && !aberto.cnpjTitular) {
      return { erro: "Não achei CPF nem CNPJ neste certificado. Use um certificado ICP-Brasil (e-CPF ou e-CNPJ)." };
    }
    return { tipo: escolha, pfx, senha, aberto };
  }
  const id = z.uuid().safeParse(escolha);
  if (!id.success) return { erro: "Escolha o certificado na lista." };
  const proc = await procuradorParaEmitir(supabaseAdmin(), id.data, perfil.contaId);
  if ("erro" in proc) return proc;
  return { tipo: "procurador", id: proc.id };
}

async function vincularCertificadoDoCadastro(empresaId: string, cert: CertificadoCadastro, perfil: Perfil): Promise<{ erro?: string }> {
  if (cert.tipo === "nenhum") return {};
  const admin = supabaseAdmin();
  if (cert.tipo === "procurador") {
    const campos = { certificado_uso: "procurador" as const, certificado_conta_id: cert.id };
    const { error } = await admin.from("empresa").update(campos).eq("id", empresaId);
    if (error) return { erro: error.message };
    await auditar(admin, { empresaId, acao: "escolher_certificado", entidade: "empresa", entidadeId: empresaId, depois: campos, quem: perfil.usuarioId, ip: ipDe(await headers()) });
    return {};
  }
  const g = await guardarCertificado(empresaId, cert.pfx, cert.senha, cert.aberto, perfil, cert.tipo);
  if (g.erro) return g;
  const { error } = await admin.from("empresa").update({ certificado_uso: "proprio" }).eq("id", empresaId);
  return error ? { erro: error.message } : {};
}

type Perfil = Awaited<ReturnType<typeof perfilAtual>>;

async function lerPfx(form: FormData): Promise<{ pfx: Buffer; senha: string } | { erro: string }> {
  const senha = String(form.get("senha") ?? "");
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0 || arquivo.size > 64 * 1024) return { erro: "Escolha o arquivo .pfx (A1) do certificado." };
  return { pfx: Buffer.from(await arquivo.arrayBuffer()), senha };
}

function abrirValido(pfx: Buffer, senha: string): CertificadoAberto | { erro: string } {
  try {
    return exigirValido(abrirPfx(pfx, senha));
  } catch (e) {
    if (e instanceof SenhaCertificadoInvalida) return { erro: "A senha não abre este certificado." };
    if (e instanceof CertificadoVencido) return { erro: `Certificado vencido: ${e.message}.` };
    throw e;
  }
}

/** Guarda o pfx cifrado (AT-013), desativa o anterior e registra trilha e log de segurança. */
async function guardarCertificado(empresaId: string, pfx: Buffer, senha: string, aberto: CertificadoAberto, perfil: Perfil, tipo: "empresa" | "responsavel" = "empresa"): Promise<{ erro?: string }> {
  const admin = supabaseAdmin();
  const c = config();
  const chave = chaveMestra(c.CERT_MASTER_KEY);
  const { arquivo: cifrado, meta } = cifrarArquivo(pfx, chave, c.CERT_KEY_VERSION);
  const senhaCripto = cifrarTexto(senha, chave, c.CERT_KEY_VERSION);
  const caminho = `${empresaId}/${aberto.sha256}.pfx.enc`;
  const up = await admin.storage.from("certificados").upload(caminho, cifrado, { contentType: "application/octet-stream", upsert: true });
  if (up.error) return { erro: `Storage: ${up.error.message}` };

  await admin.from("certificado").update({ ativo: false }).eq("empresa_id", empresaId).eq("ativo", true);
  const { data: novo, error } = await admin
    .from("certificado")
    .insert({
      empresa_id: empresaId,
      storage_path: caminho,
      pfx_cripto: meta,
      senha_cripto: senhaCripto,
      sha256: aberto.sha256,
      titular: aberto.titular,
      cnpj_titular: aberto.cnpjTitular,
      cpf_titular: aberto.cpfTitular,
      tipo,
      valido_de: aberto.validoDe.toISOString(),
      valido_ate: aberto.validoAte.toISOString(),
      enviado_por: perfil.usuarioId,
    })
    .select("id")
    .single();
  if (error) return { erro: error.message };
  const ip = ipDe(await headers());
  await logSeguranca(admin, { evento: "envio_certificado", usuarioId: perfil.usuarioId, email: perfil.email, ip, empresaId, alvo: `certificado:${novo.id}`, detalhe: { titular: aberto.titular, tipo, valido_ate: aberto.validoAte.toISOString() } });
  await auditar(admin, { empresaId, acao: "envio_certificado", entidade: "certificado", entidadeId: String(novo.id), depois: { titular: aberto.titular, tipo, sha256: aberto.sha256, valido_ate: aberto.validoAte.toISOString() }, quem: perfil.usuarioId, ip });
  return {};
}

/** Logo da empresa para o PDF da nota (DANFSe): PNG ou JPEG até 500 KB, guardada no Storage pelo servidor. */
export async function enviarLogo(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeGerirEmpresa(perfil, empresaId), "Só o escritório muda a logo da empresa.");
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Escolha a imagem da logo (PNG ou JPG)." };
  if (arquivo.size > LOGO_TAMANHO_MAX) return { erro: "A imagem passa de 500 KB. Diminua o tamanho dela e envie de novo." };
  const bytes = Buffer.from(await arquivo.arrayBuffer());
  const tipo = tipoDaImagem(bytes);
  if (!tipo) return { erro: "A logo precisa ser uma imagem PNG ou JPG." };
  const hash = createHash("sha256").update(bytes).digest("hex");
  const caminho = `${empresaId}/logo/logo-${hash.slice(0, 12)}.${tipo}`;
  const admin = supabaseAdmin();
  const up = await admin.storage.from("documentos").upload(caminho, bytes, { contentType: tipo === "png" ? "image/png" : "image/jpeg", upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) return { erro: `Não foi possível guardar a imagem: ${up.error.message}` };
  const { error } = await admin.from("empresa").update({ logo_path: caminho }).eq("id", empresaId);
  if (error) return { erro: error.message };
  revalidatePath(`/empresas/${empresaId}`);
  return { ok: true, mensagem: "Logo salva. As próximas notas já saem com ela." };
}

/** Tira a logo da empresa: o PDF volta a sair só com a logomarca da NFS-e. */
export async function removerLogo(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeGerirEmpresa(perfil, empresaId), "Só o escritório muda a logo da empresa.");
  const { error } = await supabaseAdmin().from("empresa").update({ logo_path: null }).eq("id", empresaId);
  if (error) return { erro: error.message };
  revalidatePath(`/empresas/${empresaId}`);
  return { ok: true, mensagem: "Logo retirada. As próximas notas saem com a logomarca da NFS-e." };
}

/**
 * Envio do pfx (AT-011, AT-013): abre com a senha, confere validade e dono, guarda cifrado.
 * tipo "empresa": o e-CNPJ da própria empresa (mesma raiz de CNPJ).
 * tipo "responsavel": certificado do responsável legal ou sócio (e-CPF, ou e-CNPJ de outra empresa dele);
 * a Receita confere se ele responde pela empresa. Enviar um certificado próprio volta a empresa para "proprio".
 */
export async function enviarCertificado(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeGerirCertificado(perfil) && podeGerirEmpresa(perfil, empresaId), "Só o escritório envia certificado.");
  const tipo = form.get("tipo") === "responsavel" ? "responsavel" : "empresa";
  const lido = await lerPfx(form);
  if ("erro" in lido) return lido;
  const aberto = abrirValido(lido.pfx, lido.senha);
  if ("erro" in aberto) return aberto;
  const { data: emp } = await supabaseAdmin().from("empresa").select("cnpj").eq("id", empresaId).single();
  if (!emp) return { erro: "Empresa não encontrada." };
  if (tipo === "empresa") {
    if (!aberto.cnpjTitular) {
      return { erro: "Este certificado é de pessoa física (e-CPF). Para emitir com ele, escolha \"Certificado do responsável legal\"." };
    }
    if (aberto.cnpjTitular.slice(0, 8) !== String(emp.cnpj).slice(0, 8)) {
      return { erro: `O certificado é do CNPJ ${aberto.cnpjTitular}, não desta empresa. Se for do responsável legal, escolha "Certificado do responsável legal".` };
    }
  } else if (!aberto.cpfTitular && !aberto.cnpjTitular) {
    return { erro: "Não achei CPF nem CNPJ neste certificado. Use um certificado ICP-Brasil (e-CPF ou e-CNPJ)." };
  }
  const g = await guardarCertificado(empresaId, lido.pfx, lido.senha, aberto, perfil, tipo);
  if (g.erro) return { erro: g.erro };
  await supabaseAdmin().from("empresa").update({ certificado_uso: "proprio" }).eq("id", empresaId);
  revalidatePath(`/empresas/${empresaId}`);
  const dono = tipo === "responsavel" ? " (responsável legal)" : "";
  return { ok: true, mensagem: `Certificado de ${aberto.titular}${dono} guardado, válido até ${aberto.validoAte.toLocaleDateString("pt-BR")}. A empresa passa a emitir com ele.` };
}

/**
 * Qual certificado a empresa usa para emitir, cancelar e buscar no ADN: o dela (e-CNPJ ou do responsável)
 * ou um certificado de procurador da conta. O banco confere que o procurador é da mesma conta (0027).
 */
export async function escolherCertificado(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeGerirCertificado(perfil) && podeGerirEmpresa(perfil, empresaId), "Só o escritório escolhe o certificado.");
  const escolha = String(form.get("certificado") ?? "");
  const admin = supabaseAdmin();
  let campos: { certificado_uso: "proprio" | "procurador"; certificado_conta_id?: string | null };
  let descricao: string;
  if (escolha === "proprio") {
    const { count } = await admin.from("certificado").select("id", { count: "exact", head: true }).eq("empresa_id", empresaId).eq("ativo", true);
    if (!count) return { erro: "Esta empresa ainda não tem certificado próprio. Envie o arquivo .pfx abaixo." };
    campos = { certificado_uso: "proprio" };
    descricao = "o certificado próprio da empresa";
  } else {
    const id = z.uuid().safeParse(escolha);
    if (!id.success) return { erro: "Escolha um certificado da lista." };
    const { data: proc } = await admin.from("certificado_conta").select("id, titular, valido_ate").eq("id", id.data).eq("conta_id", perfil.contaId).eq("finalidade", "procurador").eq("ativo", true).maybeSingle();
    if (!proc) return { erro: "Certificado de procurador não encontrado nesta conta." };
    if (new Date(proc.valido_ate).getTime() <= Date.now()) return { erro: "Este certificado de procurador está vencido." };
    campos = { certificado_uso: "procurador", certificado_conta_id: proc.id };
    descricao = `o certificado do procurador ${proc.titular}`;
  }
  const db = await supabaseServidor();
  const { error } = await db.from("empresa").update(campos).eq("id", empresaId);
  if (error) return { erro: error.message };
  await auditar(admin, { empresaId, acao: "escolher_certificado", entidade: "empresa", entidadeId: empresaId, depois: campos, quem: perfil.usuarioId, ip: ipDe(await headers()) });
  revalidatePath(`/empresas/${empresaId}`);
  return { ok: true, mensagem: `Pronto: a empresa passa a emitir com ${descricao}.` };
}

/**
 * Certificado de procurador (0027): guardado na conta, serve para várias empresas. Normalmente é o e-CNPJ
 * ou e-CPF do escritório contábil, com procuração eletrônica de cada empresa no Portal da Receita.
 */
export async function enviarCertificadoProcurador(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(podeGerirCertificado(perfil), "Só o escritório envia certificado de procurador.");
  const lido = await lerPfx(form);
  if ("erro" in lido) return lido;
  const aberto = abrirValido(lido.pfx, lido.senha);
  if ("erro" in aberto) return aberto;
  if (!aberto.cpfTitular && !aberto.cnpjTitular) return { erro: "Não achei CPF nem CNPJ neste certificado. Use um certificado ICP-Brasil (e-CPF ou e-CNPJ)." };
  const apelido = String(form.get("apelido") ?? "").trim().slice(0, 80) || null;
  const salvo = await guardarCertificadoConta(perfil, lido.pfx, lido.senha, aberto, "procurador", apelido, ipDe(await headers()));
  if ("erro" in salvo) return salvo;
  revalidatePath("/empresas/procuradores");
  const doc = aberto.cnpjTitular ? `CNPJ ${aberto.cnpjTitular}` : `CPF ${aberto.cpfTitular}`;
  return { ok: true, mensagem: `Certificado de ${aberto.titular} (${doc}) guardado, válido até ${aberto.validoAte.toLocaleDateString("pt-BR")}. Agora escolha nas empresas quem emite com ele.` };
}

/** Tira um certificado de procurador de uso. Só quando nenhuma empresa ativa depende dele. */
export async function desativarCertificadoProcurador(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(podeGerirCertificado(perfil), "Só o escritório mexe nos certificados de procurador.");
  const id = z.uuid().parse(form.get("id"));
  const admin = supabaseAdmin();
  const { data: proc } = await admin.from("certificado_conta").select("id, titular").eq("id", id).eq("conta_id", perfil.contaId).maybeSingle();
  if (!proc) return { erro: "Certificado não encontrado nesta conta." };
  const { data: usam } = await admin.from("empresa").select("razao_social").eq("certificado_uso", "procurador").eq("certificado_conta_id", id);
  if (usam?.length) return { erro: `Ainda emitem com ele: ${usam.map((e) => e.razao_social).join(", ")}. Troque o certificado dessas empresas antes.` };
  await admin.from("certificado_conta").update({ ativo: false }).eq("id", id);
  await auditar(admin, { empresaId: null, acao: "desativar_certificado", entidade: "certificado_conta", entidadeId: id, depois: { ativo: false }, quem: perfil.usuarioId, ip: ipDe(await headers()) });
  revalidatePath("/empresas/procuradores");
  return { ok: true, mensagem: `Certificado de ${proc.titular} retirado.` };
}

export type SugestaoCadastro = EmpresaSugerida & { titular: string; validoAte: string };

/** Cadastro pelo certificado, etapa 1: lê o A1 e consulta o CNPJ; nada é gravado. */
export async function lerCertificadoParaCadastro(form: FormData): Promise<{ erro: string } | { sugestao: SugestaoCadastro }> {
  const perfil = await perfilAtual();
  exigir(podeGerirEmpresas(perfil) && podeGerirCertificado(perfil), "Só o escritório cadastra empresa.");
  const lido = await lerPfx(form);
  if ("erro" in lido) return lido;
  const aberto = abrirValido(lido.pfx, lido.senha);
  if ("erro" in aberto) return aberto;
  if (!aberto.cnpjTitular || !cnpjValido(aberto.cnpjTitular)) {
    return { erro: "Este certificado não traz CNPJ (é de pessoa física?). Use um e-CNPJ A1 da empresa." };
  }
  try {
    const s = sugerirEmpresa(aberto.cnpjTitular, aberto.titular, await consultarCnpj(aberto.cnpjTitular));
    return { sugestao: { ...s, titular: aberto.titular, validoAte: aberto.validoAte.toISOString() } };
  } catch (e) {
    if (e instanceof EmpresaForaDoEscopo) return { erro: e.message };
    // consulta fora do ar: segue só com o que o certificado traz
    return { sugestao: { cnpj: aberto.cnpjTitular, razao_social: aberto.titular, nome_fantasia: null, regime: null, cod_municipio: null,
      municipio: "", email: null, telefone: null, titular: aberto.titular, validoAte: aberto.validoAte.toISOString(),
      avisos: [`${e instanceof Error ? e.message : String(e)} Preencha regime e município.`] } };
  }
}

/**
 * Cadastro pelo certificado, etapa 2: o usuário conferiu os dados. Abre o A1 de novo (o CNPJ gravado é sempre
 * o do certificado), cria a empresa e guarda o certificado.
 */
export async function cadastrarPeloCertificado(form: FormData): Promise<{ erro: string } | { id: string }> {
  const perfil = await perfilAtual();
  exigir(podeGerirEmpresas(perfil) && podeGerirCertificado(perfil), "Só o escritório cadastra empresa.");
  const lido = await lerPfx(form);
  if ("erro" in lido) return lido;
  const aberto = abrirValido(lido.pfx, lido.senha);
  if ("erro" in aberto) return aberto;
  if (!aberto.cnpjTitular) return { erro: "Este certificado não traz CNPJ." };
  const campos = Object.fromEntries([...form.entries()].filter(([k]) => !["arquivo", "senha"].includes(k)));
  const r = empresaSchema.safeParse({ ...campos, cnpj: aberto.cnpjTitular, id: "" });
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const { id, ...dados } = r.data;
  void id;
  const db = await supabaseServidor(); // RLS: só escritório cria empresa
  const { data, error } = await db.from("empresa").insert(dados).select("id").single();
  if (error) return { erro: error.code === "23505" ? `A empresa do CNPJ ${dados.cnpj} já está cadastrada no seu escritório. Procure em Empresas (ou em Empresas › Desativadas).` : error.message };
  await abrirTrocaEscritorio(data.id);
  const g = await guardarCertificado(data.id, lido.pfx, lido.senha, aberto, perfil);
  if (g.erro) return { erro: `Empresa criada, mas o certificado não foi guardado: ${g.erro}. Envie de novo na página da empresa.` };
  revalidatePath("/empresas");
  return { id: data.id };
}

const usuarioSchema = z.object({
  empresa_id: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  nome: z.string().trim().min(1).max(200),
  email: z.email(),
  papel: z.enum(["escritorio_admin", "escritorio_operador", "cliente_admin", "cliente_usuario"]),
});

/** AT-026: admin do cliente cria usuário só na própria empresa, com papel de cliente. */
export async function criarUsuario(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = usuarioSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  const empresaId = d.papel.startsWith("cliente") ? (d.empresa_id ?? null) : null;
  if (!podeCriarUsuario(perfil, empresaId, d.papel as Papel)) return { erro: "Você não pode criar este usuário." };
  // usuário do escritório: por enquanto só o dono do produto, em Contas e acessos (11/12/2026)
  if (!empresaId && !podeGerirUsuariosDaConta(perfil, perfil.contaId)) return { erro: "Usuários do escritório são liberados pelo suporte do Teu Emissor." };
  const admin = supabaseAdmin();
  const email = d.email.trim().toLowerCase();
  const { count } = await admin.from("perfil_usuario").select("usuario_id", { count: "exact", head: true }).ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`));
  if ((count ?? 0) > 0) return { erro: "Este e-mail já tem acesso ao emissor. Cada pessoa entra com um e-mail próprio." };
  // 18/12/2026: em vez de senha inicial na tela, a pessoa recebe por e-mail o link para criar a senha (mesmo convite do escritório)
  const l = await linkDeAcesso(email, d.nome, true);
  if ("erro" in l) return l;
  const p = await admin.from("perfil_usuario").insert({ usuario_id: l.usuarioId, conta_id: perfil.contaId, empresa_id: empresaId, papel: d.papel, nome: d.nome, email, criado_por: perfil.usuarioId });
  if (p.error) {
    if (l.link.includes("tipo=invite")) await admin.auth.admin.deleteUser(l.usuarioId);
    return { erro: p.error.message };
  }
  await auditar(admin, { empresaId, acao: "criar_usuario", entidade: "perfil_usuario", entidadeId: l.usuarioId, depois: { email, papel: d.papel }, quem: perfil.usuarioId });
  revalidatePath(empresaId ? `/empresas/${empresaId}` : "/empresas");
  const aviso = await entregarLink({ email, nome: d.nome, link: l.link, tipo: "convite", respostaPara: perfil.email });
  return { ok: true, mensagem: `Usuário criado. ${aviso}` };
}

/** Manda de novo o link de senha para um usuário da empresa (não recebeu, venceu ou esqueceu a senha). */
export async function reenviarLinkUsuario(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const usuarioId = z.uuid().parse(form.get("usuario_id"));
  const admin = supabaseAdmin();
  const { data: u } = await admin.from("perfil_usuario").select("email, nome, papel, empresa_id").eq("usuario_id", usuarioId).maybeSingle();
  if (!u?.email || !u.empresa_id) return { erro: "Usuário não encontrado." };
  if (!podeCriarUsuario(perfil, u.empresa_id, u.papel as Papel)) return { erro: "Você não pode mandar link para este usuário." };
  const { data: auth } = await admin.auth.admin.getUserById(usuarioId);
  const l = await linkDeAcesso(u.email, u.nome ?? "", false);
  if ("erro" in l) return { erro: l.erro };
  await auditar(admin, { empresaId: u.empresa_id, acao: "novo_link_acesso", entidade: "perfil_usuario", entidadeId: usuarioId, depois: { email: u.email }, quem: perfil.usuarioId });
  const aviso = await entregarLink({ email: u.email, nome: u.nome ?? "", link: l.link, tipo: auth.user?.last_sign_in_at ? "nova_senha" : "convite", respostaPara: perfil.email });
  return { ok: true, mensagem: aviso };
}

const edicaoUsuarioSchema = z.object({
  usuario_id: z.uuid(),
  nome: z.string().trim().min(1, "informe o nome").max(200),
  // no próprio cadastro a tela só manda o nome
  email: z.string().trim().toLowerCase().pipe(z.email("e-mail inválido")).optional(),
  papel: z.enum(["cliente_admin", "cliente_usuario"]).optional(),
  ativo: z.enum(["sim", "nao"]).optional(),
});

/** Muda nome, e-mail, perfil e acesso de um usuário da empresa já salvo (22/12/2026). */
export async function editarUsuario(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const r = edicaoUsuarioSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  const admin = supabaseAdmin();
  const { data: alvo } = await admin.from("perfil_usuario").select("usuario_id, empresa_id, nome, email, papel, ativo").eq("usuario_id", d.usuario_id).maybeSingle();
  if (!alvo) return { erro: "Usuário não encontrado." };
  const emailAntigo = String(alvo.email ?? "").toLowerCase();
  const novo = { nome: d.nome, email: d.email ?? emailAntigo, papel: d.papel ?? alvo.papel, ativo: d.ativo ? d.ativo === "sim" : alvo.ativo };
  const erro = conferirEdicao(perfil, alvo, novo);
  if (erro) return { erro };
  const mudouEmail = novo.email !== emailAntigo;
  if (!mudouEmail && novo.nome === alvo.nome && novo.papel === alvo.papel && novo.ativo === alvo.ativo) return { ok: true, mensagem: "Nada mudou." };

  let jaEntrou = true;
  if (mudouEmail) {
    const { count } = await admin.from("perfil_usuario").select("usuario_id", { count: "exact", head: true }).ilike("email", novo.email.replace(/[\\%_]/g, (c) => `\\${c}`)).neq("usuario_id", d.usuario_id);
    if ((count ?? 0) > 0) return { erro: "Este e-mail já tem acesso ao emissor. Cada pessoa entra com um e-mail próprio." };
    // o e-mail é o login: muda primeiro no Supabase Auth
    const a = await admin.auth.admin.updateUserById(d.usuario_id, { email: novo.email, email_confirm: true });
    if (a.error) return { erro: /already|registered|exists/i.test(a.error.message) ? "Este e-mail já tem acesso ao emissor. Cada pessoa entra com um e-mail próprio." : `Não consegui trocar o e-mail: ${a.error.message}` };
    jaEntrou = Boolean(a.data.user?.last_sign_in_at);
  }
  const { error } = await admin.from("perfil_usuario").update(novo).eq("usuario_id", d.usuario_id);
  if (error) {
    // o login não pode ficar com um e-mail e o cadastro com outro
    if (mudouEmail && emailAntigo) await admin.auth.admin.updateUserById(d.usuario_id, { email: emailAntigo, email_confirm: true });
    return { erro: error.message };
  }
  await auditar(admin, {
    empresaId: alvo.empresa_id, acao: "editar_usuario", entidade: "perfil_usuario", entidadeId: d.usuario_id,
    antes: { nome: alvo.nome, email: alvo.email, papel: alvo.papel, ativo: alvo.ativo }, depois: novo, quem: perfil.usuarioId, ip: ipDe(await headers()),
  });
  revalidatePath(`/empresas/${alvo.empresa_id}`);

  const partes = ["Alterações salvas."];
  if (novo.papel !== alvo.papel) partes.push(`${novo.nome} agora tem o perfil ${PAPEL_CLIENTE[novo.papel as keyof typeof PAPEL_CLIENTE]}.`);
  if (novo.ativo !== alvo.ativo) partes.push(novo.ativo ? `${novo.nome} voltou a ter acesso.` : `${novo.nome} não entra mais no emissor. O que essa pessoa fez continua guardado.`);
  if (mudouEmail && jaEntrou) partes.push(`Agora ${novo.nome} entra com ${novo.email} e a mesma senha de antes. Avise a pessoa.`);
  if (mudouEmail && !jaEntrou && novo.ativo) {
    // ainda não criou a senha: o convite foi para o e-mail antigo, então manda outro para o novo
    const l = await linkDeAcesso(novo.email, novo.nome, false);
    partes.push("erro" in l ? `Não consegui gerar o link de senha (${l.erro}); use "Enviar link de senha".` : await entregarLink({ email: novo.email, nome: novo.nome, link: l.link, tipo: "convite", respostaPara: perfil.email }));
  }
  return { ok: true, mensagem: partes.join(" ") };
}

export async function retomarEmpresa(form: FormData): Promise<void> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeGerirEmpresa(perfil, empresaId));
  await supabaseAdmin().rpc("fn_retomar_empresa", { p_empresa_id: empresaId, p_quem: perfil.usuarioId });
  revalidatePath(`/empresas/${empresaId}`);
}

/**
 * Desativar: a empresa some das listas, do menu e dos workers (ADN, cadastros); notas e cadastros ficam.
 * Reativar desfaz.
 */
export async function alterarAtivaEmpresa(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeGerirEmpresa(perfil, empresaId), "Só o escritório desativa empresa.");
  const ativa = form.get("ativa") === "true";
  const db = await supabaseServidor();
  const { error } = await db.from("empresa").update({ ativa }).eq("id", empresaId);
  if (error) return { erro: error.message };
  // desativar com pedido de troca aberto: a emissão passa para o escritório novo na hora
  if (!ativa) await concluirTrocasDaOrigem(empresaId, "desativada", perfil.usuarioId);
  await auditar(supabaseAdmin(), { empresaId, acao: ativa ? "reativar_empresa" : "desativar_empresa", entidade: "empresa", entidadeId: empresaId, depois: { ativa }, quem: perfil.usuarioId, ip: ipDe(await headers()) });
  if (!ativa && (await cookies()).get(COOKIE_EMPRESA)?.value === empresaId) (await cookies()).delete(COOKIE_EMPRESA);
  revalidatePath("/", "layout");
  return { ok: true, mensagem: ativa ? "Empresa reativada: voltou para a lista de empresas." : "Empresa desativada. Ela fica em Empresas › Desativadas e pode ser reativada." };
}

/**
 * Excluir de vez: só empresa sem nenhuma nota, importação ou documento (nota fiscal não se apaga) e sem
 * usuários. Apaga certificado, tomadores, serviços e avisos dela. Pede o CNPJ digitado como confirmação.
 */
export async function excluirEmpresa(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  exigir(podeGerirEmpresa(perfil, empresaId), "Só o escritório exclui empresa.");
  const admin = supabaseAdmin();
  const { data: emp } = await admin.from("empresa").select("id, cnpj, razao_social").eq("id", empresaId).maybeSingle();
  if (!emp) return { erro: "Empresa não encontrada." };
  if (String(form.get("confirmacao") ?? "").replace(/\D/g, "") !== emp.cnpj) return { erro: "Digite o CNPJ da empresa para confirmar a exclusão." };
  const contar = async (tabela: string) => (await admin.from(tabela).select("*", { count: "exact", head: true }).eq("empresa_id", empresaId)).count ?? 0;
  const [notas, importacoes, documentos, usuarios, cobrancas] = await Promise.all([contar("nota"), contar("importacao"), contar("documento"), contar("perfil_usuario"), contar("cobranca_empresa")]);
  if (notas > 0) return { erro: `Esta empresa tem ${notas} ${notas === 1 ? "nota" : "notas"}. Nota fiscal não pode ser apagada; use Desativar.` };
  if (importacoes + documentos > 0) return { erro: "Esta empresa tem arquivos importados guardados. Use Desativar." };
  if (usuarios > 0) return { erro: `Esta empresa tem ${usuarios} ${usuarios === 1 ? "usuário" : "usuários"} de acesso. Use Desativar.` };
  if (cobrancas > 0) return { erro: "Esta empresa tem mensalidade ativa. Fale com o suporte para encerrar a cobrança antes de excluir." };

  // a trilha grava antes de apagar: se não gravar, nada é apagado (AT-033)
  await auditar(admin, { empresaId, acao: "excluir_empresa", entidade: "empresa", entidadeId: empresaId, antes: { cnpj: emp.cnpj, razao_social: emp.razao_social }, quem: perfil.usuarioId, ip: ipDe(await headers()) });
  const { data: certs } = await admin.from("certificado").select("storage_path").eq("empresa_id", empresaId);
  const caminhos = (certs ?? []).map((c) => String(c.storage_path)).filter(Boolean);
  if (caminhos.length) await admin.storage.from("certificados").remove(caminhos);
  for (const tabela of ["aviso", "adn_cursor", "certificado", "tomador", "servico"]) {
    const { error } = await admin.from(tabela).delete().eq("empresa_id", empresaId);
    if (error) return { erro: `Não foi possível apagar ${tabela}: ${error.message}` };
  }
  const { error } = await admin.from("empresa").delete().eq("id", empresaId);
  if (error) return { erro: error.message };
  if ((await cookies()).get(COOKIE_EMPRESA)?.value === empresaId) (await cookies()).delete(COOKIE_EMPRESA);
  revalidatePath("/", "layout");
  redirect("/empresas");
}

/** Liga ou desliga o RAD ou o DAS nesta empresa (0029). Só se a conta tiver o módulo. */
export async function alterarModuloEmpresa(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const modulo = z.enum(["rad", "das"]).parse(form.get("modulo"));
  exigir(podeGerirEmpresa(perfil, empresaId), "Só o escritório liga módulos na empresa.");
  exigir(temModulo(perfil, modulo), "Este módulo não está liberado para a sua conta.");
  const ligado = form.get("ligado") === "true";
  const admin = supabaseAdmin();
  const { error } = await admin.from("empresa_modulo").upsert({ empresa_id: empresaId, modulo, ligado, atualizado_em: new Date().toISOString() }, { onConflict: "empresa_id,modulo" });
  if (error) return { erro: error.message };
  await auditar(admin, { empresaId, acao: ligado ? "ligar_modulo" : "desligar_modulo", entidade: "empresa", entidadeId: empresaId, depois: { modulo, ligado }, quem: perfil.usuarioId, ip: ipDe(await headers()) });
  revalidatePath(`/empresas/${empresaId}`);
  return { ok: true, mensagem: ligado ? "Módulo ligado nesta empresa." : "Módulo desligado nesta empresa. Os dados ficam guardados." };
}

/**
 * Troca de escritório (0037), lado do escritório antigo: "Desativar emissão aqui" passa a emissão para o
 * escritório novo na hora; "Contestar" leva o caso para o dono do produto decidir.
 */
export async function responderTroca(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  const trocaId = z.uuid().parse(form.get("troca_id"));
  const resposta = z.enum(["liberar", "contestar"]).parse(form.get("resposta"));
  const admin = supabaseAdmin();
  const { data: t } = await admin.from("troca_escritorio").select("id, empresa_origem_id, situacao").eq("id", trocaId).maybeSingle();
  if (!t || !podeGerirEmpresa(perfil, String(t.empresa_origem_id))) return { erro: "Pedido não encontrado." };
  if (t.situacao !== "pendente") return { erro: "Este pedido já foi respondido." };
  if (resposta === "liberar") {
    const { error } = await admin.rpc("fn_concluir_troca_escritorio", { p_troca_id: trocaId, p_como: "liberada", p_quem: perfil.usuarioId });
    if (error) return { erro: error.message };
  } else {
    const { error } = await admin.from("troca_escritorio").update({ situacao: "contestada", contestada_em: new Date().toISOString() }).eq("id", trocaId).eq("situacao", "pendente");
    if (error) return { erro: error.message };
    await admin.rpc("fn_avisar", { p_empresa_id: null, p_tipo: "troca_escritorio", p_nota_id: null, p_mensagem: "Um escritório contestou uma troca de escritório. Veja em Contas e acessos.", p_quem: perfil.usuarioId });
  }
  await auditar(admin, { empresaId: String(t.empresa_origem_id), acao: resposta === "liberar" ? "liberar_troca_escritorio" : "contestar_troca_escritorio", entidade: "troca_escritorio", entidadeId: trocaId, quem: perfil.usuarioId, ip: ipDe(await headers()) });
  revalidatePath("/", "layout");
  return { ok: true, mensagem: resposta === "liberar" ? "Pronto: a emissão desta empresa passou para o outro escritório. As notas antigas continuam aqui." : "Contestação enviada. O suporte do TEU EMISSOR vai decidir; até lá, nada muda." };
}
