"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditar } from "@/lib/auditoria/audit";
import { exigir, podeGerirEmpresa, temModulo } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { config } from "@/lib/config";
import { chaveMestra, cifrarTexto } from "@/lib/crypto/cert-vault";
import { comparar, lerValoresDevidos, type DadosEntregar, type ValorDevido } from "@/lib/das/pgdas2027";
import { chamarPgdas, ErroReceita, obterToken, type CredencialReceita } from "@/lib/das/receita-integra";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Estado } from "../notas/actions";
import { cnpjQueDeclara, credencialDaConta, credencialDaEmpresa, credencialPropria, declaracaoDoMes, jaTransmitida } from "./pgdas";

const competenciaSchema = z.string().regex(/^\d{4}-\d{2}-01$/);
const soDigitos = (v: FormDataEntryValue | null) => String(v ?? "").replace(/\D/g, "");

/** Escritório da conta, TEU DAS liberado e ligado na empresa (como as outras ações do DAS). */
async function exigirDas(empresaId: string) {
  const perfil = await perfilAtual();
  exigir(podeGerirEmpresa(perfil, empresaId), "Só o escritório fala com a Receita pelo TEU DAS.");
  exigir(temModulo(perfil, "das"), "O TEU DAS não está liberado para a sua conta.");
  const admin = supabaseAdmin();
  const { data } = await admin.from("empresa_modulo").select("ligado").eq("empresa_id", empresaId).eq("modulo", "das").maybeSingle();
  exigir(Boolean(data?.ligado), "Ligue o TEU DAS no cadastro desta empresa.");
  const { data: empresa } = await admin.from("empresa").select("id, cnpj, conta_id").eq("id", empresaId).single();
  exigir(Boolean(empresa), "Empresa não encontrada.");
  return { perfil, admin, empresa: { id: String(empresa!.id), cnpj: String(empresa!.cnpj), contaId: String(empresa!.conta_id) } };
}

const erroTexto = (e: unknown) => (e instanceof ErroReceita ? e.message : e instanceof Error && /receita_credencial|das_declaracao/.test(e.message) ? "Rode antes o SQL 0040_pgdas_api.sql no banco." : "Não deu para falar com a Receita agora. Tente de novo em alguns minutos.");

/** Campos da credencial, iguais para o escritório e para a empresa. */
function lerCredencial(form: FormData) {
  const clientId = String(form.get("client_id") ?? "").trim();
  const clientSecret = String(form.get("client_secret") ?? "").trim();
  const validoAte = String(form.get("valido_ate") ?? "").trim();
  const erro = clientId.length < 4 ? "Cole o Client ID." : validoAte && !/^\d{4}-\d{2}-\d{2}$/.test(validoAte) ? "Data de validade inválida." : null;
  return { clientId, clientSecret, validoAte, erro };
}

/** Testa o token e monta as colunas para guardar (guarda mesmo se a Receita não responder). Sem segredo novo, mantém o atual. */
async function prepararCredencial(usuarioId: string, documento: string, lida: { clientId: string; clientSecret: string; validoAte: string }, atual: CredencialReceita | null) {
  const clientSecret = lida.clientSecret || (atual?.clientId === lida.clientId ? atual.clientSecret : "");
  if (!clientSecret) return null;
  let teste = "a Receita aceitou a credencial.";
  let ok = true;
  try {
    await obterToken({ clientId: lida.clientId, clientSecret, documentoAutor: documento });
  } catch (e) {
    ok = false;
    teste = e instanceof ErroReceita ? e.message : "não deu para testar agora.";
  }
  const c = config();
  const agora = new Date().toISOString();
  return {
    ok,
    mensagem: ok ? `Credencial guardada: ${teste}` : `Credencial guardada, mas o teste falhou: ${teste}`,
    colunas: {
      documento_autor: documento, client_id: lida.clientId, client_secret_cripto: cifrarTexto(clientSecret, chaveMestra(c.CERT_MASTER_KEY), c.CERT_KEY_VERSION),
      valido_ate: lida.validoAte || null, ultimo_teste_em: agora, ultimo_teste_ok: ok, atualizado_por: usuarioId, atualizado_em: agora,
    },
  };
}

/** Credencial do escritório (Client ID e Client Secret do Receita Integra). Só o administrador do escritório. */
export async function salvarCredencialReceita(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(perfil.ativo && perfil.papel === "escritorio_admin", "Só o administrador do escritório cadastra a credencial da Receita.");
  exigir(temModulo(perfil, "das"), "O TEU DAS não está liberado para a sua conta.");
  const documento = soDigitos(form.get("documento"));
  if (documento.length !== 14 && documento.length !== 11) return { erro: "Informe o CNPJ do escritório (ou o CPF) que gerou a credencial." };
  const lida = lerCredencial(form);
  if (lida.erro) return { erro: lida.erro };
  const admin = supabaseAdmin();
  const atual = lida.clientSecret ? null : await credencialDaConta(admin, perfil.contaId).catch(() => null);
  const nova = await prepararCredencial(perfil.usuarioId, documento, lida, atual);
  if (!nova) return { erro: "Cole o Client Secret." };
  const { error } = await admin.from("receita_credencial").upsert({ conta_id: perfil.contaId, ...nova.colunas }, { onConflict: "conta_id" });
  if (error) return { erro: /receita_credencial/.test(error.message) ? "Rode antes o SQL 0040_pgdas_api.sql no banco." : error.message };
  await auditar(admin, { empresaId: null, acao: "credencial_receita", entidade: "conta", entidadeId: perfil.contaId, depois: { documento, client_id: lida.clientId, valido_ate: lida.validoAte || null, teste_ok: nova.ok }, quem: perfil.usuarioId });
  revalidatePath("/das");
  revalidatePath("/das/configuracoes");
  return { ok: true, mensagem: nova.mensagem };
}

/** Administrador do escritório, com o TEU DAS ligado na empresa. */
async function exigirAdminDaEmpresa(form: FormData) {
  const r = await exigirDas(z.uuid().parse(form.get("empresa_id")));
  exigir(r.perfil.papel === "escritorio_admin", "Só o administrador do escritório cadastra a credencial da Receita.");
  return r;
}

/**
 * Credencial gerada pela própria empresa, para quem não deu procuração ao escritório. O autor do pedido é sempre o CNPJ
 * que declara (a matriz): só assim autor e contribuinte são o mesmo e a Receita não pede procuração.
 */
export async function salvarCredencialEmpresa(_: Estado, form: FormData): Promise<Estado> {
  const { perfil, admin, empresa } = await exigirAdminDaEmpresa(form);
  const lida = lerCredencial(form);
  if (lida.erro) return { erro: lida.erro };
  const atual = lida.clientSecret ? null : await credencialPropria(admin, empresa).catch(() => null);
  const declara = await cnpjQueDeclara(admin, empresa);
  const nova = await prepararCredencial(perfil.usuarioId, declara.cnpj, lida, atual);
  if (!nova) return { erro: "Cole o Client Secret." };
  const { error } = await admin.from("receita_credencial_empresa").upsert(
    { conta_id: empresa.contaId, cnpj_base: empresa.cnpj.slice(0, 8), empresa_id: declara.id, ...nova.colunas }, { onConflict: "conta_id,cnpj_base" });
  if (error) return { erro: /receita_credencial_empresa/.test(error.message) ? "Rode antes o SQL 0048_credencial_empresa.sql no banco." : error.message };
  await auditar(admin, { empresaId: empresa.id, acao: "credencial_receita_empresa", entidade: "empresa", entidadeId: declara.id, depois: { documento: declara.cnpj, client_id: lida.clientId, valido_ate: lida.validoAte || null, teste_ok: nova.ok }, quem: perfil.usuarioId });
  revalidatePath("/das");
  revalidatePath("/das/configuracoes");
  return { ok: true, mensagem: nova.mensagem };
}

/** Tira a credencial da empresa: ela volta a usar a do escritório (com procuração). */
export async function removerCredencialEmpresa(_: Estado, form: FormData): Promise<Estado> {
  const { perfil, admin, empresa } = await exigirAdminDaEmpresa(form);
  if (form.get("confirmo") !== "on") return { erro: "Marque a confirmação antes de remover." };
  const { data, error } = await admin.from("receita_credencial_empresa").delete().eq("conta_id", empresa.contaId).eq("cnpj_base", empresa.cnpj.slice(0, 8)).select("documento_autor, client_id");
  if (error) return { erro: error.message };
  if (data.length > 0) await auditar(admin, { empresaId: empresa.id, acao: "credencial_receita_empresa_remover", entidade: "empresa", entidadeId: empresa.id, antes: { documento: data[0]!.documento_autor, client_id: data[0]!.client_id }, quem: perfil.usuarioId });
  revalidatePath("/das");
  revalidatePath("/das/configuracoes");
  return { ok: true, mensagem: "Credencial removida. Esta empresa volta a usar a do escritório." };
}

async function opcoes(form: FormData, admin: ReturnType<typeof supabaseAdmin>, cnpj: string, competencia: string) {
  const ja = await jaTransmitida(admin, cnpj, competencia);
  const pedido = String(form.get("tipo") ?? "");
  const tipo: 1 | 2 = pedido === "2" || (pedido !== "1" && ja) ? 2 : 1;
  return { tipo, primeiroPeriodo: form.get("primeiro_periodo") === "on" };
}

async function guardarPdfs(admin: ReturnType<typeof supabaseAdmin>, empresaId: string, competencia: string, pdfs: Record<string, unknown>) {
  const arquivos: Record<string, string> = {};
  const pasta = `${empresaId}/${competencia.slice(0, 7)}/${Date.now()}`;
  for (const [nome, b64] of Object.entries(pdfs)) {
    if (typeof b64 !== "string" || b64.length < 20) continue;
    const caminho = `${pasta}-${nome}.pdf`;
    const { error } = await admin.storage.from("das").upload(caminho, Buffer.from(b64, "base64"), { contentType: "application/pdf", upsert: false });
    if (!error) arquivos[nome] = caminho;
  }
  return arquivos;
}

/**
 * Conferir com a Receita: manda a declaração SEM transmitir (indicadorTransmissao false) e guarda os valores que a
 * Receita calculou, lado a lado com os nossos. Não entrega nada.
 */
export async function conferirComReceita(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const competencia = competenciaSchema.parse(form.get("competencia"));
  const { perfil, admin, empresa } = await exigirDas(empresaId);
  const cred = await credencialDaEmpresa(admin, empresa).catch(() => null);
  if (!cred) return { erro: "Cadastre antes a credencial da Receita (TEU DAS › Configurações)." };
  const d = await declaracaoDoMes(admin, empresa, competencia, await opcoes(form, admin, empresa.cnpj, competencia));
  if (!d.dados || d.pendencias.length > 0) return { erro: d.pendencias.join(" ") };
  const dados: DadosEntregar = { ...d.dados, indicadorTransmissao: false, indicadorComparacao: false };
  const base = { empresa_id: empresaId, competencia, operacao: "conferencia", cnpj_contribuinte: dados.cnpjCompleto, tipo_declaracao: dados.declaracao.tipoDeclaracao, enviado: dados, valores_nossos: d.nossos, criado_por: perfil.usuarioId };
  try {
    const r = await chamarPgdas("entregar", cred, dados.cnpjCompleto, dados);
    const valores = lerValoresDevidos((r.dados as { valoresDevidos?: unknown } | null)?.valoresDevidos);
    const { error } = await admin.from("das_declaracao").insert({ ...base, situacao: "ok", valores_receita: valores, mensagens: r.mensagens });
    if (error) return { erro: erroTexto(error) };
    const c = comparar(d.nossos, valores);
    revalidatePath("/das");
    return c.igual
      ? { ok: true, mensagem: "A Receita calculou o mesmo valor do TEU DAS, tributo a tributo. Já dá para transmitir." }
      : { ok: true, mensagem: "A Receita calculou valores diferentes do TEU DAS. Veja a comparação abaixo antes de transmitir." };
  } catch (e) {
    await admin.from("das_declaracao").insert({ ...base, situacao: "erro", erro: erroTexto(e), mensagens: e instanceof ErroReceita ? e.mensagens : null });
    revalidatePath("/das");
    return { erro: erroTexto(e) };
  }
}

/**
 * Transmitir: só depois de uma conferência ok com os mesmos dados de agora. Vai com indicadorComparacao = true e os
 * valores que a Receita devolveu na conferência (se mudar 1 centavo, a Receita não transmite). Não tem volta:
 * depois, só retificadora.
 */
export async function transmitirDeclaracao(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const competencia = competenciaSchema.parse(form.get("competencia"));
  const conferenciaId = z.uuid().parse(form.get("conferencia_id"));
  if (form.get("confirmo") !== "on") return { erro: "Marque a confirmação antes de transmitir." };
  const { perfil, admin, empresa } = await exigirDas(empresaId);
  const cred = await credencialDaEmpresa(admin, empresa).catch(() => null);
  if (!cred) return { erro: "Cadastre antes a credencial da Receita." };
  const { data: conf } = await admin.from("das_declaracao").select("enviado, valores_receita, valores_nossos, criado_em")
    .eq("id", conferenciaId).eq("empresa_id", empresaId).eq("competencia", competencia).eq("operacao", "conferencia").eq("situacao", "ok").maybeSingle();
  if (!conf) return { erro: "Confira com a Receita antes de transmitir." };
  const enviado = conf.enviado as DadosEntregar;
  const d = await declaracaoDoMes(admin, empresa, competencia, { tipo: enviado.declaracao.tipoDeclaracao, primeiroPeriodo: Boolean(enviado.declaracao.receitasBrutasAnteriores) });
  if (!d.dados || d.pendencias.length > 0) return { erro: d.pendencias.join(" ") };
  const agora: DadosEntregar = { ...d.dados, indicadorTransmissao: false, indicadorComparacao: false };
  if (JSON.stringify(agora) !== JSON.stringify(enviado)) return { erro: "As notas ou o histórico mudaram depois da conferência. Clique em Conferir com a Receita de novo." };
  const valores = (conf.valores_receita ?? []) as ValorDevido[];
  const c = comparar((conf.valores_nossos ?? []) as ValorDevido[], valores);
  if (!c.igual && form.get("aceito_diferenca") !== "on") return { erro: "Os valores da Receita estão diferentes do TEU DAS. Marque que você conferiu a diferença para transmitir com os valores da Receita." };
  const dados: DadosEntregar = { ...enviado, indicadorTransmissao: true, indicadorComparacao: true, valoresParaComparacao: valores };
  const base = { empresa_id: empresaId, competencia, operacao: "transmissao", cnpj_contribuinte: dados.cnpjCompleto, tipo_declaracao: dados.declaracao.tipoDeclaracao, enviado: dados, valores_nossos: conf.valores_nossos, criado_por: perfil.usuarioId };
  try {
    const r = await chamarPgdas("entregar", cred, dados.cnpjCompleto, dados);
    const t = (r.dados ?? {}) as { idDeclaracao?: string; dataHoraTransmissao?: string; valoresDevidos?: unknown; declaracao?: string; recibo?: string; notificacaoMaed?: string; darf?: string; detalhamentoDarfMaed?: unknown };
    const arquivos = await guardarPdfs(admin, empresaId, competencia, { declaracao: t.declaracao, recibo: t.recibo, maed: t.notificacaoMaed, darf_maed: t.darf });
    const quando = /^\d{14}$/.test(t.dataHoraTransmissao ?? "")
      ? `${t.dataHoraTransmissao!.slice(0, 4)}-${t.dataHoraTransmissao!.slice(4, 6)}-${t.dataHoraTransmissao!.slice(6, 8)}T${t.dataHoraTransmissao!.slice(8, 10)}:${t.dataHoraTransmissao!.slice(10, 12)}:${t.dataHoraTransmissao!.slice(12, 14)}-03:00`
      : new Date().toISOString();
    await admin.from("das_declaracao").insert({ ...base, situacao: "ok", numero_declaracao: t.idDeclaracao ?? null, transmitida_em: quando, valores_receita: lerValoresDevidos(t.valoresDevidos), mensagens: r.mensagens, arquivos, guia: t.detalhamentoDarfMaed ?? null });
    await auditar(admin, { empresaId, acao: "das_transmitir", entidade: "empresa", entidadeId: empresaId, depois: { competencia, autor: cred.documentoAutor, numero: t.idDeclaracao ?? null, tipo: dados.declaracao.tipoDeclaracao, valores }, quem: perfil.usuarioId });
    revalidatePath("/das");
    const maed = t.notificacaoMaed ? " Saiu também a multa por atraso (MAED): baixe a notificação e o DARF." : "";
    return { ok: true, mensagem: `Declaração transmitida${t.idDeclaracao ? ` (nº ${t.idDeclaracao})` : ""}. Agora gere o DAS.${maed}` };
  } catch (e) {
    await admin.from("das_declaracao").insert({ ...base, situacao: "erro", erro: erroTexto(e), mensagens: e instanceof ErroReceita ? e.mensagens : null });
    revalidatePath("/das");
    return { erro: erroTexto(e) };
  }
}

/** Gerar DAS do mês (declaração já transmitida). Data de consolidação opcional (tem de ser futura). */
export async function gerarGuiaDas(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const competencia = competenciaSchema.parse(form.get("competencia"));
  const consolidacao = String(form.get("consolidacao") ?? "").trim();
  if (consolidacao && !/^\d{4}-\d{2}-\d{2}$/.test(consolidacao)) return { erro: "Data de pagamento inválida." };
  const { perfil, admin, empresa } = await exigirDas(empresaId);
  const cred = await credencialDaEmpresa(admin, empresa).catch(() => null);
  if (!cred) return { erro: "Cadastre antes a credencial da Receita." };
  const d = await declaracaoDoMes(admin, empresa, competencia, { tipo: 1, primeiroPeriodo: false });
  const cnpj = d.matriz ?? empresa.cnpj;
  const dados = { periodoApuracao: competencia.slice(0, 4) + competencia.slice(5, 7), ...(consolidacao ? { dataConsolidacao: consolidacao.replace(/-/g, "") } : {}) };
  const base = { empresa_id: empresaId, competencia, operacao: "guia", cnpj_contribuinte: cnpj, enviado: dados, criado_por: perfil.usuarioId };
  try {
    const r = await chamarPgdas("gerarDas", cred, cnpj, dados);
    const lista = (Array.isArray(r.dados) ? r.dados : r.dados ? [r.dados] : []) as { pdf?: string; detalhamento?: Record<string, unknown> }[];
    const das = lista[0];
    if (!das?.pdf) throw new ErroReceita("A Receita não devolveu o PDF do DAS.", r.mensagens);
    const arquivos = await guardarPdfs(admin, empresaId, competencia, { das: das.pdf });
    await admin.from("das_declaracao").insert({ ...base, situacao: "ok", mensagens: r.mensagens, arquivos, guia: das.detalhamento ?? null });
    await auditar(admin, { empresaId, acao: "das_gerar_guia", entidade: "empresa", entidadeId: empresaId, depois: { competencia, numero: das.detalhamento?.numeroDocumento ?? null, valores: das.detalhamento?.valores ?? null }, quem: perfil.usuarioId });
    revalidatePath("/das");
    return { ok: true, mensagem: "DAS gerado. Baixe o PDF no quadro abaixo." };
  } catch (e) {
    await admin.from("das_declaracao").insert({ ...base, situacao: "erro", erro: erroTexto(e), mensagens: e instanceof ErroReceita ? e.mensagens : null });
    revalidatePath("/das");
    return { erro: erroTexto(e) };
  }
}

/** Consultar declaração/recibo pelo número (17 dígitos): traz de novo os PDFs, inclusive de declaração feita no portal. */
export async function consultarDeclaracao(_: Estado, form: FormData): Promise<Estado> {
  const empresaId = z.uuid().parse(form.get("empresa_id"));
  const competencia = competenciaSchema.parse(form.get("competencia"));
  const numero = soDigitos(form.get("numero"));
  if (numero.length !== 17) return { erro: "O número da declaração tem 17 dígitos." };
  const { perfil, admin, empresa } = await exigirDas(empresaId);
  const cred = await credencialDaEmpresa(admin, empresa).catch(() => null);
  if (!cred) return { erro: "Cadastre antes a credencial da Receita." };
  const d = await declaracaoDoMes(admin, empresa, competencia, { tipo: 1, primeiroPeriodo: false });
  const cnpj = d.matriz ?? empresa.cnpj;
  const base = { empresa_id: empresaId, competencia, operacao: "consulta", cnpj_contribuinte: cnpj, numero_declaracao: numero, enviado: { numeroDeclaracao: numero }, criado_por: perfil.usuarioId };
  try {
    const r = await chamarPgdas("consultar", cred, cnpj, { numeroDeclaracao: numero });
    const x = (Array.isArray(r.dados) ? r.dados[0] : r.dados) as { recibo?: { pdf?: string }; declaracao?: { pdf?: string }; maed?: { pdfNotificacao?: string; pdfDarf?: string } } | null;
    const arquivos = await guardarPdfs(admin, empresaId, competencia, { recibo: x?.recibo?.pdf, declaracao: x?.declaracao?.pdf, maed: x?.maed?.pdfNotificacao, darf_maed: x?.maed?.pdfDarf });
    await admin.from("das_declaracao").insert({ ...base, situacao: "ok", mensagens: r.mensagens, arquivos });
    revalidatePath("/das");
    return { ok: true, mensagem: `Declaração ${numero} encontrada: ${Object.keys(arquivos).length} PDF(s) guardado(s).` };
  } catch (e) {
    await admin.from("das_declaracao").insert({ ...base, situacao: "erro", erro: erroTexto(e), mensagens: e instanceof ErroReceita ? e.mensagens : null });
    revalidatePath("/das");
    return { erro: erroTexto(e) };
  }
}
