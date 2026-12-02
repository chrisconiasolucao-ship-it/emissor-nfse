import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { eEscritorio, type Perfil } from "@/lib/auth/permissoes";
import { config } from "@/lib/config";
import { chaveMestra, decifrarArquivo, decifrarTexto, type Cifrado, type MetaCifra } from "@/lib/crypto/cert-vault";
import { abrirPfx, certificadosPem, exigirValido, type CertificadoAberto } from "@/lib/crypto/pfx";
import { abrirCertificadoDaEmpresa } from "@/lib/fila/portas-supabase";
import { SemCertificado } from "@/lib/fila/worker";
import { documento } from "@/lib/formato";
import { dataBR, rotuloPeriodo } from "@/lib/relatorios/calculos";
import { relatorioPdf, type QuadroAssinaturas } from "@/lib/relatorios/exportar";
import { montarRelatorio } from "@/lib/relatorios/montar";
import type { supabaseServidor } from "@/lib/supabase/server";
import { assinarCampo, prepararCampos, type Assinante } from "./pades";

type Db = Awaited<ReturnType<typeof supabaseServidor>>;

export class AssinaturaIndisponivel extends Error {}

/** Período por competência, AAAA-MM (ex.: de 2025-11 até 2026-11). */
export type Pedido = { id: string; empresa_id: string; conta_id: string; de: string; ate: string };
export type ResultadoAssinatura = { storagePath: string; sha256: string; total: string; assinaturas: { papel: string; nome: string; documento: string }[] };

type Aberto = { pfx: Buffer; senha: string; aberto: CertificadoAberto };

/** Certificado do contador da conta (assinatura_contador → certificado_conta), decifrado só em memória. */
async function certificadoDoContador(admin: SupabaseClient, contaId: string): Promise<{ cert: Aberto; nome: string; crc: string }> {
  const { data: conf } = await admin.from("assinatura_contador").select("certificado_conta_id, nome, crc").eq("conta_id", contaId).maybeSingle();
  if (!conf) throw new AssinaturaIndisponivel("O escritório ainda não fez o Cadastro do contador (menu Escritório › Cadastro do contador).");
  const { data: c } = await admin.from("certificado_conta").select("storage_path, pfx_cripto, senha_cripto, sha256, conta_id").eq("id", conf.certificado_conta_id).eq("ativo", true).maybeSingle();
  if (!c || c.conta_id !== contaId) throw new AssinaturaIndisponivel("O certificado do contador não está mais ativo. Envie o novo em Cadastro do contador.");
  const arq = await admin.storage.from("certificados").download(String(c.storage_path));
  if (arq.error || !arq.data) throw new Error(`não baixou o certificado do contador: ${arq.error?.message ?? "vazio"}`);
  const chave = chaveMestra(config().CERT_MASTER_KEY);
  const pfx = decifrarArquivo(Buffer.from(await arq.data.arrayBuffer()), c.pfx_cripto as MetaCifra, chave);
  const senha = decifrarTexto(c.senha_cripto as Cifrado, chave);
  const aberto = abrirPfx(pfx, senha);
  if (aberto.sha256 !== String(c.sha256).trim()) throw new Error("o certificado do contador guardado não é o que foi enviado (SHA-256 diferente)");
  try {
    exigirValido(aberto);
  } catch {
    throw new AssinaturaIndisponivel(`O certificado do contador venceu em ${aberto.validoAte.toLocaleDateString("pt-BR")}. Envie o novo em Cadastro do contador.`);
  }
  return { cert: { pfx, senha, aberto }, nome: String(conf.nome), crc: String(conf.crc) };
}

const docTitular = (a: CertificadoAberto) => (a.cnpjTitular ? `CNPJ ${documento(a.cnpjTitular)}` : a.cpfTitular ? `CPF ${documento(a.cpfTitular)}` : "");

/**
 * Gera o PDF do faturamento do período e assina: 1º a empresa (o certificado próprio que ela usa para emitir,
 * e-CNPJ ou e-CPF do responsável), depois o contador. Empresa que emite pelo procurador não tem certificado
 * próprio aqui: sai só a assinatura do contador, e o PDF diz isso.
 * db: sessão de quem está agindo (o relatório respeita o RLS dele); admin: certificados e Storage.
 */
export type PdfAssinado = { pdf: Uint8Array; total: string; assinaturas: ResultadoAssinatura["assinaturas"] };

export async function montarFaturamentoAssinado(db: Db, admin: SupabaseClient, perfil: Perfil & { nome: string | null; email: string | null }, pedido: Omit<Pedido, "id">): Promise<PdfAssinado> {
  const contador = await certificadoDoContador(admin, pedido.conta_id);

  let empresa: Aberto | null = null;
  let semEmpresa = "";
  try {
    const e = await abrirCertificadoDaEmpresa(admin, pedido.empresa_id);
    if (e.origem === "procurador") semEmpresa = "A empresa emite pelo certificado de procurador, então este relatório leva só a assinatura do contador.";
    else empresa = e;
  } catch (e) {
    if (e instanceof SemCertificado) semEmpresa = "A empresa não tem certificado próprio ativo no sistema, então este relatório leva só a assinatura do contador.";
    else if (e instanceof Error && /vencido/.test(e.message)) semEmpresa = "O certificado da empresa está vencido, então este relatório leva só a assinatura do contador.";
    else throw e;
  }

  const { relatorio } = await montarRelatorio("faturamento", db, perfil, null, { empresa: pedido.empresa_id, de: pedido.de, ate: pedido.ate });
  const agora = new Date();
  const quando = dataBR(agora.toISOString(), true);
  const itens: QuadroAssinaturas["itens"] = [];
  if (empresa) itens.push({ papel: empresa.aberto.cnpjTitular ? "Pela empresa (certificado e-CNPJ)" : "Pela empresa (responsável legal, certificado e-CPF)", nome: empresa.aberto.titular, detalhe: `${docTitular(empresa.aberto)} · assinado em ${quando}` });
  itens.push({ papel: "Contador responsável", nome: contador.nome, detalhe: [`CRC ${contador.crc}`, `certificado de ${contador.cert.aberto.titular}`, docTitular(contador.cert.aberto), `assinado em ${quando}`].filter(Boolean).join(" · ") });
  const avisos = [
    "Documento assinado digitalmente com certificado ICP-Brasil (MP 2.200-2/2001).",
    "Para conferir: abra este PDF no Adobe Reader (painel Assinaturas) ou envie o arquivo em validar.iti.gov.br.",
    `Posição do faturamento em ${quando}.`,
    ...(semEmpresa ? [semEmpresa] : []),
  ];
  const rodape = {
    geradoEm: quando,
    geradoPor: perfil.nome ?? perfil.email ?? "usuário",
    ambiente: process.env.NFSE_AMBIENTE === "producao" ? "PRODUÇÃO" : "PRODUÇÃO RESTRITA (teste, sem valor fiscal)",
  };
  const base = await relatorioPdf(relatorio, rodape, { itens, avisos });
  const { bytes, campos } = await prepararCampos(base, [...(empresa ? ["Empresa"] : []), "Contador"]);

  const assinante = (c: Aberto, nome: string, motivo: string): Assinante => ({
    chavePem: c.aberto.chavePrivadaPem,
    certificadosPem: certificadosPem(c.pfx, c.senha),
    nome, motivo, local: "Brasil", quando: agora,
  });
  let pdf = bytes;
  let k = 0;
  if (empresa) pdf = assinarCampo(pdf, campos[k++]!, assinante(empresa, empresa.aberto.titular, `Confirmo o faturamento de ${rotuloPeriodo(pedido.de, pedido.ate).replace(/^ano /, "")}`));
  pdf = assinarCampo(pdf, campos[k]!, assinante(contador.cert, contador.nome, `Contador responsavel, CRC ${contador.crc}`));

  return {
    pdf,
    total: String(relatorio.total?.[2] ?? "0"),
    assinaturas: [
      ...(empresa ? [{ papel: "empresa", nome: empresa.aberto.titular, documento: docTitular(empresa.aberto) }] : []),
      { papel: "contador", nome: contador.nome, documento: `CRC ${contador.crc}` },
    ],
  };
}

/** Pedido do cliente: gera, assina e guarda o PDF para ele baixar depois. */
export async function gerarFaturamentoAssinado(db: Db, admin: SupabaseClient, perfil: Perfil & { nome: string | null; email: string | null }, pedido: Pedido): Promise<ResultadoAssinatura> {
  const { pdf, total, assinaturas } = await montarFaturamentoAssinado(db, admin, perfil, pedido);
  const sha256 = createHash("sha256").update(pdf).digest("hex");
  const storagePath = `${pedido.empresa_id}/faturamento-assinado/${pedido.id}-${sha256.slice(0, 12)}.pdf`;
  const up = await admin.storage.from("documentos").upload(storagePath, Buffer.from(pdf), { contentType: "application/pdf", upsert: false });
  if (up.error) throw new Error(`não guardou o PDF assinado: ${up.error.message}`);
  return { storagePath, sha256, total, assinaturas };
}

/** Quem decide pedidos: o escritório da conta da empresa. */
export const podeAssinarPelaConta = (p: Perfil, empresaId: string) => eEscritorio(p) && p.empresasDaConta.includes(empresaId);
