/**
 * Assinatura digital de PDF no padrão PAdES (ETSI.CAdES.detached, perfil básico B-B), com certificado A1
 * ICP-Brasil. O PDF nasce com os campos de assinatura vazios (prepararCampos) e cada assinatura entra numa
 * atualização incremental: a segunda assinatura não mexe nos bytes cobertos pela primeira, então as duas
 * continuam válidas no Adobe Reader e no validador do ITI.
 *
 * Feito à mão (pdf-lib não assina e o pkcs7 do node-forge não gera o atributo signingCertificateV2,
 * obrigatório no PAdES). A CMS é montada com o ASN.1 do node-forge e assinada com o crypto do Node.
 */
import forge from "node-forge";
import { createHash, createPrivateKey, sign as assinarRsa } from "node:crypto";
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFString, type PDFRef } from "pdf-lib";

const { asn1 } = forge;
const OID = {
  data: "1.2.840.113549.1.7.1",
  signedData: "1.2.840.113549.1.7.2",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  signingCertificateV2: "1.2.840.113549.1.9.16.2.47",
  sha256: "2.16.840.1.101.3.4.2.1",
  rsaEncryption: "1.2.840.113549.1.1.1",
};

/** Espaço reservado para a CMS (bytes). Certificado + cadeia ICP-Brasil (4 a 5 certificados) cabem com folga. */
const RESERVA = 24_000;
const MARCA_BYTERANGE = "/ByteRange [0 /********** /********** /**********]";

export type Assinante = {
  /** chave privada em PEM (sai do pfx aberto em memória; nunca é gravada) */
  chavePem: string;
  /** certificado do titular primeiro, depois a cadeia (PEM) */
  certificadosPem: string[];
  /** nome que aparece no painel de assinaturas do leitor de PDF */
  nome: string;
  motivo: string;
  local?: string;
  quando?: Date;
};

export type CampoAssinatura = { nome: string; objeto: number; pagina: number };

/* ---------------------------------------------------------------- campos */

/**
 * Cria no PDF os campos de assinatura (invisíveis; o quadro visível já está desenhado na página) e devolve
 * os bytes com tabela xref clássica, que é o que a atualização incremental abaixo sabe estender.
 */
export async function prepararCampos(pdf: Uint8Array, nomes: string[]): Promise<{ bytes: Uint8Array; campos: CampoAssinatura[] }> {
  const doc = await PDFDocument.load(pdf);
  const ctx = doc.context;
  const pagina = doc.getPages().at(-1)!;
  const campos: CampoAssinatura[] = [];
  const refs: PDFRef[] = [];
  for (const nome of nomes) {
    const dict = ctx.obj({
      Type: "Annot", Subtype: "Widget", FT: "Sig", F: 132,
      T: PDFString.of(nome),
      Rect: [0, 0, 0, 0],
      P: pagina.ref,
    });
    const ref = ctx.register(dict);
    refs.push(ref);
    campos.push({ nome, objeto: ref.objectNumber, pagina: pagina.ref.objectNumber });
  }
  const annots = pagina.node.lookup(PDFName.of("Annots"));
  if (annots instanceof PDFArray) refs.forEach((r) => annots.push(r));
  else pagina.node.set(PDFName.of("Annots"), ctx.obj(refs));
  doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: refs, SigFlags: PDFNumber.of(3) }));
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, campos };
}

/* ---------------------------------------------------------------- assinatura */

const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

/** Data no formato do PDF: D:AAAAMMDDHHmmSS+00'00' (UTC). */
function dataPdf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}+00'00'`;
}

/** Texto para string literal do PDF: só ASCII imprimível (o resto vira equivalente sem acento). */
function textoPdf(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "?").replace(/([\\()])/g, "\\$1");
}

/** Lê o trailer da última revisão: /Root, /Info, /Size e onde fica a xref anterior. */
function lerTrailer(texto: string): { root: string; info: string | null; size: number; prev: number } {
  const sx = texto.lastIndexOf("startxref");
  if (sx < 0) throw new Error("PDF sem startxref");
  const prev = Number(texto.slice(sx + 9).trim().split(/\s/)[0]);
  const tr = texto.lastIndexOf("trailer");
  if (tr < 0 || tr > sx) throw new Error("PDF sem trailer clássico (salve com useObjectStreams: false)");
  const dic = texto.slice(tr, sx);
  const root = dic.match(/\/Root\s+(\d+\s+\d+\s+R)/)?.[1];
  const size = Number(dic.match(/\/Size\s+(\d+)/)?.[1]);
  if (!root || !size || !Number.isFinite(prev)) throw new Error("trailer do PDF ilegível");
  return { root, info: dic.match(/\/Info\s+(\d+\s+\d+\s+R)/)?.[1] ?? null, size, prev };
}

/**
 * Assina o campo indicado numa atualização incremental. Devolve o PDF inteiro (bytes anteriores intactos +
 * revisão nova). Pode ser chamada de novo no resultado para o próximo campo.
 */
export function assinarCampo(pdf: Uint8Array, campo: CampoAssinatura, a: Assinante): Uint8Array {
  const base = latin1(pdf);
  const t = lerTrailer(base);
  const quando = a.quando ?? new Date();
  const nSig = t.size;
  const objSig =
    `${nSig} 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached ${MARCA_BYTERANGE} ` +
    `/Contents <${"0".repeat(RESERVA * 2)}> /Name (${textoPdf(a.nome)}) /Reason (${textoPdf(a.motivo)})` +
    `${a.local ? ` /Location (${textoPdf(a.local)})` : ""} /M (${dataPdf(quando)}) >>\nendobj\n`;
  const objCampo =
    `${campo.objeto} 0 obj\n<< /Type /Annot /Subtype /Widget /FT /Sig /F 132 /T (${textoPdf(campo.nome)}) ` +
    `/Rect [0 0 0 0] /P ${campo.pagina} 0 R /V ${nSig} 0 R >>\nendobj\n`;

  // monta a revisão nova, guardando onde cada objeto começa
  let rev = base.endsWith("\n") ? "" : "\n";
  const offSig = pdf.length + Buffer.byteLength(rev, "latin1");
  rev += objSig;
  const offCampo = pdf.length + Buffer.byteLength(rev, "latin1");
  rev += objCampo;
  const offXref = pdf.length + Buffer.byteLength(rev, "latin1");
  const linha = (o: number) => `${String(o).padStart(10, "0")} 00000 n \n`;
  const secoes = [[campo.objeto, offCampo], [nSig, offSig]].sort((x, y) => x[0]! - y[0]!);
  rev += "xref\n0 1\n0000000000 65535 f \n" + secoes.map(([n, o]) => `${n} 1\n${linha(o!)}`).join("");
  rev += `trailer\n<< /Size ${nSig + 1} /Root ${t.root}${t.info ? ` /Info ${t.info}` : ""} /Prev ${t.prev} >>\nstartxref\n${offXref}\n%%EOF\n`;

  let saida = base + rev;
  // ByteRange: tudo menos o miolo do /Contents <...>
  const inicioSig = offSig;
  const posContents = saida.indexOf("/Contents <", inicioSig) + "/Contents ".length; // posição do "<"
  const fimContents = posContents + 2 + RESERVA * 2; // depois do ">"
  const faixa = [0, posContents, fimContents, saida.length - fimContents];
  const posBR = saida.indexOf(MARCA_BYTERANGE, inicioSig);
  const novoBR = `/ByteRange [${faixa.join(" ")}]`.padEnd(MARCA_BYTERANGE.length, " ");
  if (novoBR.length !== MARCA_BYTERANGE.length) throw new Error("ByteRange não coube no espaço reservado");
  saida = saida.slice(0, posBR) + novoBR + saida.slice(posBR + MARCA_BYTERANGE.length);

  const bytes = Buffer.from(saida, "latin1");
  const coberto = Buffer.concat([bytes.subarray(faixa[0]!, faixa[1]!), bytes.subarray(faixa[2]!, faixa[2]! + faixa[3]!)]);
  const cms = cmsDestacada(createHash("sha256").update(coberto).digest(), a);
  const hex = cms.toString("hex");
  if (hex.length > RESERVA * 2) throw new Error("assinatura maior que o espaço reservado no PDF");
  bytes.write(hex, posContents + 1, "latin1");
  return new Uint8Array(bytes);
}

/* ---------------------------------------------------------------- CMS (CAdES-BES) */

const seq = (v: forge.asn1.Asn1[]) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, v);
const set = (v: forge.asn1.Asn1[]) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SET, true, v);
const oid = (o: string) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(o).getBytes());
const int = (n: number) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.INTEGER, false, asn1.integerToDer(n).getBytes());
const octets = (b: Buffer) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, b.toString("binary"));
const nulo = () => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.NULL, false, "");
const der = (a: forge.asn1.Asn1) => Buffer.from(asn1.toDer(a).getBytes(), "binary");
const algoritmo = (o: string) => seq([oid(o), nulo()]);

function cmsDestacada(digest: Buffer, a: Assinante): Buffer {
  const [titularPem, ...cadeiaPem] = a.certificadosPem;
  if (!titularPem) throw new Error("certificado do assinante ausente");
  const certDer = (pem: string) => Buffer.from(forge.pem.decode(pem)[0]!.body, "binary");
  const titularDer = certDer(titularPem);
  // emissor e número de série exatamente como estão no certificado (bytes originais)
  const tbs = asn1.fromDer(titularDer.toString("binary")).value[0] as forge.asn1.Asn1;
  const campos = tbs.value as forge.asn1.Asn1[];
  const comVersao = campos[0]!.tagClass === asn1.Class.CONTEXT_SPECIFIC;
  const serial = campos[comVersao ? 1 : 0]!;
  const emissor = campos[comVersao ? 3 : 2]!;
  const emissorESerial = () => seq([asn1.fromDer(asn1.toDer(emissor)), asn1.fromDer(asn1.toDer(serial))]);

  // atributos assinados: tipo de conteúdo, resumo do PDF e o certificado usado (ESS signingCertificateV2)
  const atributos = [
    seq([oid(OID.contentType), set([oid(OID.data)])]),
    seq([oid(OID.messageDigest), set([octets(digest)])]),
    seq([oid(OID.signingCertificateV2), set([seq([seq([seq([
      octets(createHash("sha256").update(titularDer).digest()),
      seq([seq([asn1.create(asn1.Class.CONTEXT_SPECIFIC, 4, true, [asn1.fromDer(asn1.toDer(emissor))])]), asn1.fromDer(asn1.toDer(serial))]),
    ])])])])]),
  ];
  // SET OF em DER vai ordenado pelos bytes
  atributos.sort((x, y) => Buffer.compare(der(x), der(y)));
  const assinados = der(set(atributos));
  const assinatura = assinarRsa("sha256", assinados, createPrivateKey(a.chavePem));

  const signerInfo = seq([
    int(1),
    emissorESerial(),
    algoritmo(OID.sha256),
    asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, atributos),
    algoritmo(OID.rsaEncryption),
    octets(assinatura),
  ]);
  const certs = [titularPem, ...cadeiaPem].map((p) => asn1.fromDer(certDer(p).toString("binary")));
  const signedData = seq([
    int(1),
    set([algoritmo(OID.sha256)]),
    seq([oid(OID.data)]),
    asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, certs),
    set([signerInfo]),
  ]);
  return der(seq([oid(OID.signedData), asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [signedData])]));
}

/* ---------------------------------------------------------------- conferência */

/** Quantas assinaturas o PDF tem e se cada ByteRange cobre o arquivo até a sua revisão (usado nos testes). */
export function conferirAssinaturas(pdf: Uint8Array): { assinaturas: number; faixas: number[][] } {
  const texto = latin1(pdf);
  const faixas = [...texto.matchAll(/\/ByteRange \[(\d+) (\d+) (\d+) (\d+)\s*\]/g)].map((m) => m.slice(1, 5).map(Number));
  return { assinaturas: faixas.length, faixas };
}
