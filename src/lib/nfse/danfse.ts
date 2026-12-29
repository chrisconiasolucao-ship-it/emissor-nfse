import { XMLParser } from "fast-xml-parser";
import { PDFDocument, type PDFFont, type PDFPage, StandardFonts, degrees, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { lerValor } from "@/lib/money";
import { contribuicoesRetidas } from "./retencoes";
import { LOGO_NFSE_PNG_BASE64 } from "./logo-nfse";

/**
 * DANFSe gerado pelo próprio sistema a partir do XML autorizado, no leiaute da NT 008 SE/CGNFS-e v1.02
 * (a API oficial de DANFSe foi suspensa em 03/08/2026). A4 retrato, uma página. Posições, rótulos, fundos e linhas
 * medidos no DANFSe v2.0 que o portal nacional gera (PDFsharp), para o nosso sair igual ao baixado de lá.
 * Arial/Microsoft Sans Serif são substituídas por Helvetica (fonte padrão do PDF, métrica equivalente).
 */
export type SituacaoDanfse = "autorizada" | "cancelada" | "substituida";
export type NomeMunicipio = (codIbge: string) => Promise<string | null> | string | null;
/** Onde sai a logo da empresa: ao lado da logomarca da NFS-e (padrão) ou no lugar dela. */
export type PosicaoLogo = "ao_lado" | "no_lugar";
export type OpcoesDanfse = {
  nomeMunicipio?: NomeMunicipio;
  situacao?: SituacaoDanfse;
  /** Logo da empresa (PNG ou JPEG). Sem logo, ou se a imagem não abrir, sai só a logomarca da NFS-e. */
  logoEmpresa?: Uint8Array | null;
  posicaoLogo?: PosicaoLogo;
};

const CM = 28.3465;
const ALTURA_A4 = 841.89;
const LARGURA_A4 = 595.28;
// medidas do DANFSe v2.0 baixado do portal nacional (cm a partir do canto superior esquerdo)
const X0 = 0.3;
const LARGURA = 20.4;
const COL = [0.3, 5.4, 10.5, 15.6];
const L1 = 5.1;
const L2 = 10.2;
const RECUO = 0.12; // texto começa 0,12 cm depois da coluna
const LINHA = 0.675; // altura de uma linha de campos dos blocos
const PRETO = rgb(0, 0, 0);
const CINZA_FUNDO = rgb(0.949, 0.949, 0.949);
const VERMELHO = rgb(0.85, 0, 0);
const CINZA_MARCA = rgb(0.65, 0.65, 0.65);
const URL_CONSULTA = "https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=";
/** UF pelos dois primeiros dígitos do código IBGE do município. */
const UF_IBGE: Record<string, string> = {
  "11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO", "21": "MA", "22": "PI", "23": "CE", "24": "RN", "25": "PB",
  "26": "PE", "27": "AL", "28": "SE", "29": "BA", "31": "MG", "32": "ES", "33": "RJ", "35": "SP", "41": "PR", "42": "SC", "43": "RS", "50": "MS",
  "51": "MT", "52": "GO", "53": "DF",
};

const OPCOES = {
  tpEmit: { "1": "Prestador", "2": "Tomador", "3": "Intermediário" },
  cStat: { "100": "NFS-e Gerada", "101": "NFS-e de Substituição Gerada", "102": "NFS-e de Decisão Judicial", "103": "NFS-e Avulsa", "107": "NFS-e MEI" },
  finNFSe: { "0": "NFS-e regular" },
  opSimpNac: { "1": "Não Optante", "2": "Optante - Microempreendedor Individual (MEI)", "3": "Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)" },
  regApTribSN: {
    "1": "Regime de apuração dos tributos federais e municipal pelo SN",
    "2": "Tributos federais pelo SN e ISSQN por fora do SN conforme legislação municipal",
    "3": "Tributos federais e municipal por fora do SN conforme legislações respectivas",
  },
  tribISSQN: { "1": "Operação Tributável", "2": "Imunidade", "3": "Exportação de Serviço", "4": "Não Incidência" },
  regEspTrib: { "0": "Nenhum", "1": "Ato Cooperado (Cooperativa)", "2": "Estimativa", "3": "Microempresa Municipal", "4": "Notário ou Registrador", "5": "Profissional Autônomo", "6": "Sociedade de Profissionais", "9": "Outros" },
  tpRetISSQN: { "1": "Não Retido", "2": "Retido pelo Tomador", "3": "Retido pelo Intermediário" },
  tpImunidade: { "0": "Imunidade (tipo não informado)", "1": "Patrimônio, renda ou serviços", "2": "Templos de qualquer culto", "3": "Partidos, sindicatos, educação e assistência", "4": "Livros, jornais e periódicos", "5": "Fonogramas e videofonogramas" },
  tpSusp: { "1": "Exigibilidade Suspensa por Decisão Judicial", "2": "Exigibilidade Suspensa por Processo Administrativo" },
  tpBM: { "1": "Isenção", "2": "Redução da BC em %", "3": "Redução da BC em R$", "4": "Alíquota Diferenciada" },
  tpRetPisCofins: {
    "0": "PIS/COFINS/CSLL Não Retidos", "1": "PIS/COFINS Retidos", "2": "PIS/COFINS Não Retidos", "3": "PIS/COFINS/CSLL Retidos",
    "4": "PIS/COFINS Retidos, CSLL Não Retido", "5": "PIS Retido, COFINS/CSLL Não Retido", "6": "COFINS Retido, PIS/CSLL Não Retido",
    "7": "PIS Não Retido, COFINS/CSLL Retidos", "8": "PIS/COFINS Não Retidos, CSLL Retido", "9": "COFINS Não Retido, PIS/CSLL Retidos",
  },
} as const;

type No = Record<string, unknown>;
const no = (x: unknown): No => (x && typeof x === "object" ? (x as No) : {});
const txt = (x: unknown): string | null => (x == null || typeof x === "object" || String(x) === "" ? null : String(x));
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false, trimValues: true });

const TRACO = "-";
const opcao = (tabela: Record<string, string>, v: string | null) => (v == null ? TRACO : (tabela[v] ?? v));

export function mascaraDocumento(d: No): string {
  const cnpj = txt(d.CNPJ);
  if (cnpj) return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  const cpf = txt(d.CPF);
  if (cpf) return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return txt(d.NIF) ?? TRACO;
}

/** "1350.00" → "R$ 1.350,00"; ausente → "-". */
export function moeda(v: string | null): string {
  if (v == null) return TRACO;
  const [int, dec] = lerValor(v).toFixed(2).split(".");
  return `R$ ${int!.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}`;
}
const percentual = (v: string | null) => (v == null ? TRACO : `${lerValor(v).toFixed(2).replace(".", ",")}%`);

/** "2026-11-26T15:30:07-03:00" → "26/11/2026 15:30:07" (hora local do XML). */
export function dataHora(v: string | null): string {
  if (!v) return TRACO;
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2}))?/);
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}` : ""}` : v;
}

const codigoTrib = (c: string | null) => (c && /^\d{6}$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2, 4)}.${c.slice(4)}` : (c ?? TRACO));
const codigoNbs = (c: string | null) => (c && /^\d{9}$/.test(c) ? `${c[0]}.${c.slice(1, 5)}.${c.slice(5, 7)}.${c.slice(7)}` : (c ?? TRACO));
const cep = (c: string | null) => (c && /^\d{8}$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2, 5)}-${c.slice(5)}` : c);

/** Fontes padrão do PDF usam WinAnsi: troca o que não cabe nela (ex.: travessão longo, emoji). */
function limpo(s: string): string {
  return s
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

type Pessoa = { doc: string; im: string; fone: string; nome: string; municipio: string; ibgeCep: string; endereco: string; email: string };
type Municipio = (codIbge: string | null) => Promise<string | null>;

/** Código IBGE como no portal: 4302808 → 43.02808. */
const codigoIbge = (c: string) => (/^\d{7}$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2)}` : c);

async function pessoa(p: No, municipio: Municipio, extra?: { nome?: string | null; end?: No }): Promise<Pessoa> {
  const end = no(p.end);
  const nac = no(end.endNac);
  const ext = no(end.endExt);
  const endExtra = no(extra?.end);
  const cMun = txt(nac.cMun) ?? txt(endExtra.cMun);
  const cepTxt = txt(nac.CEP) ?? txt(endExtra.CEP);
  const lgr = txt(end.xLgr) ?? txt(endExtra.xLgr);
  const partes = [lgr, txt(end.nro) ?? txt(endExtra.nro), txt(end.xCpl) ?? txt(endExtra.xCpl), txt(end.xBairro) ?? txt(endExtra.xBairro)].filter(Boolean);
  const nomeMun = cMun ? await municipio(cMun) : txt(ext.xCidade);
  return {
    doc: mascaraDocumento(p),
    im: txt(p.IM) ?? TRACO,
    fone: txt(p.fone) ?? TRACO,
    nome: txt(p.xNome) ?? extra?.nome ?? TRACO,
    municipio: nomeMun ?? TRACO,
    ibgeCep: cMun ? `${codigoIbge(cMun)} / ${cep(cepTxt) ?? TRACO}` : (txt(ext.cEndPost) ?? TRACO),
    endereco: partes.length ? partes.join(", ") : TRACO,
    email: txt(p.email) ?? TRACO,
  };
}

class Desenho {
  y = 0; // cm a partir do topo
  constructor(public page: PDFPage, public normal: PDFFont, public negrito: PDFFont) {}

  private py(cm: number) {
    return ALTURA_A4 - cm * CM;
  }
  /** Fundo cinza sem borda (como no portal). */
  fundo(esq: number, sup: number, larg: number, alt: number) {
    this.page.drawRectangle({ x: esq * CM, y: this.py(sup + alt), width: larg * CM, height: alt * CM, color: CINZA_FUNDO });
  }
  caixa(esq: number, sup: number, larg: number, alt: number, espessura = 1) {
    this.page.drawRectangle({ x: esq * CM, y: this.py(sup + alt), width: larg * CM, height: alt * CM, borderColor: PRETO, borderWidth: espessura });
  }
  /** Corta com reticências para caber na largura e no máximo de caracteres. */
  cabe(texto: string, fonte: PDFFont, tam: number, larguraCm: number, max = 2000): string {
    let t = limpo(texto);
    if (t.length > max) t = t.slice(0, max - 3) + "...";
    const limite = (larguraCm - RECUO) * CM - 2;
    if (fonte.widthOfTextAtSize(t, tam) <= limite) return t;
    while (t.length > 1 && fonte.widthOfTextAtSize(t + "...", tam) > limite) t = t.slice(0, -1);
    return t + "...";
  }
  texto(t: string, esqCm: number, baseCm: number, tam: number, fonte: PDFFont, cor = PRETO) {
    this.page.drawText(limpo(t), { x: esqCm * CM, y: this.py(baseCm), size: tam, font: fonte, color: cor });
  }
  centro(t: string, esqCm: number, largCm: number, baseCm: number, tam: number, fonte: PDFFont, cor = PRETO) {
    const s = limpo(t);
    const w = fonte.widthOfTextAtSize(s, tam);
    this.page.drawText(s, { x: esqCm * CM + (largCm * CM - w) / 2, y: this.py(baseCm), size: tam, font: fonte, color: cor });
  }
  /**
   * Campo: rótulo em negrito em cima e conteúdo 7 pt embaixo, começando na linha atual (this.y).
   * Nos blocos o rótulo é 6 pt; no quadro de dados da NFS-e (grande) é 7 pt e a linha é mais alta.
   */
  campo(rotulo: string, valor: string, esq: number, larg: number, opts: { grande?: boolean; max?: number } = {}) {
    const tam = opts.grande ? 7 : 6;
    const [bRot, bVal] = opts.grande ? [0.28, 0.56] : [0.25, 0.53];
    this.texto(this.cabe(rotulo, this.negrito, tam, larg), esq + RECUO, this.y + bRot, tam, this.negrito);
    this.texto(this.cabe(valor, this.normal, 7, larg, opts.max), esq + RECUO, this.y + bVal, 7, this.normal);
  }
  /** Linha de cima do bloco + título 7 pt em caixa alta sobre fundo cinza na primeira coluna. */
  tituloBloco(t: string) {
    this.linhaDivisoria(this.y);
    this.fundo(X0, this.y + 0.01, L1, 0.67);
    this.texto(this.cabe(t, this.negrito, 7, L1), X0 + RECUO, this.y + 0.29, 7, this.negrito);
  }
  linhaDivisoria(supCm: number) {
    this.page.drawLine({ start: { x: X0 * CM, y: this.py(supCm) }, end: { x: (X0 + LARGURA) * CM, y: this.py(supCm) }, thickness: 0.5, color: PRETO });
  }
  /** Bloco não preenchido: só o texto fixo centralizado, numa faixa de 0,30 cm. */
  textoFixo(t: string) {
    this.linhaDivisoria(this.y);
    this.centro(t, X0, LARGURA, this.y + 0.28, 7, this.normal);
    this.y += 0.295;
  }
  /** Texto corrido com quebra de linha; a 1ª linha fica uma entrelinha abaixo de `sup`. Devolve a altura usada. */
  paragrafo(t: string, esq: number, larg: number, sup: number, altMax: number, tam = 7): number {
    const palavras = limpo(t).split(" ");
    const linhas: string[] = [];
    let atual = "";
    for (const p of palavras) {
      const tentativa = atual ? `${atual} ${p}` : p;
      if (this.normal.widthOfTextAtSize(tentativa, tam) > (larg - 2 * RECUO) * CM && atual) {
        linhas.push(atual);
        atual = p;
      } else atual = tentativa;
    }
    if (atual) linhas.push(atual);
    const entrelinha = (tam + 1.5) / CM;
    const cabem = Math.max(1, Math.floor(altMax / entrelinha));
    const usadas = linhas.slice(0, cabem);
    if (linhas.length > cabem) usadas[cabem - 1] = this.cabe(usadas[cabem - 1] + "...", this.normal, tam, larg);
    usadas.forEach((l, i) => this.texto(l, esq + RECUO, sup + entrelinha * (i + 1), tam, this.normal));
    return usadas.length * entrelinha;
  }
}

type Imagem = Awaited<ReturnType<PDFDocument["embedPng"]>>;

/** Desenha a imagem dentro da caixa (cm a partir do topo), sem distorcer, centrada na vertical. */
function encaixar(page: PDFPage, img: Imagem, esq: number, sup: number, largMax: number, altMax: number) {
  const escala = Math.min((largMax * CM) / img.width, (altMax * CM) / img.height);
  const w = img.width * escala;
  const h = img.height * escala;
  page.drawImage(img, { x: esq * CM, y: ALTURA_A4 - sup * CM - (altMax * CM + h) / 2, width: w, height: h });
}

/** Abre PNG ou JPEG pela assinatura do arquivo; imagem inválida vira null (o PDF sai sem ela). */
async function abrirImagem(doc: PDFDocument, bytes: Uint8Array | null): Promise<Imagem | null> {
  if (!bytes || bytes.length < 4) return null;
  // cópia própria: o leitor de JPEG do pdf-lib ignora o deslocamento de Buffers que dividem memória
  bytes = Uint8Array.from(bytes);
  try {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return await doc.embedPng(bytes);
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return await doc.embedJpg(bytes);
  } catch {
    return null;
  }
  return null;
}

/**
 * Cabeçalho, canto esquerdo: logomarca colorida da NFS-e (no portal: 4,08 x 0,81 cm em 0,42 / 0,36).
 * Com logo da empresa: "ao_lado" põe a logo dela entre a logomarca e o título; "no_lugar" troca a logomarca pela dela.
 */
async function desenharLogos(doc: PDFDocument, page: PDFPage, logoEmpresa: Uint8Array | null, posicao: PosicaoLogo) {
  const empresa = await abrirImagem(doc, logoEmpresa);
  if (empresa && posicao === "no_lugar") {
    encaixar(page, empresa, 0.42, 0.3, 4.6, 1.0);
    return;
  }
  const nfse = await doc.embedPng(Buffer.from(LOGO_NFSE_PNG_BASE64, "base64"));
  encaixar(page, nfse, 0.42, 0.36, 4.08, 0.81);
  if (empresa) encaixar(page, empresa, 4.75, 0.3, 3.3, 1.0);
}

/** Gera o DANFSe (PDF) a partir do XML da NFS-e autorizada, no desenho do DANFSe v2.0 do portal nacional. */
export async function gerarDanfse(xml: string, opts: OpcoesDanfse = {}): Promise<Buffer> {
  const nomeMun: NomeMunicipio = opts.nomeMunicipio ?? ((c) => c);
  const raiz = no(parser.parse(xml));
  const inf = no(no(raiz.NFSe).infNFSe);
  const dps = no(no(inf.DPS).infDPS);
  if (!Object.keys(inf).length || !Object.keys(dps).length) throw new Error("XML não é uma NFS-e autorizada do padrão nacional");

  const chave = (txt(inf["@Id"]) ?? "").replace(/^NFS/, "");
  const emit = no(inf.emit);
  const emitEnd = no(emit.enderNac);
  const prest = no(dps.prest);
  const regTrib = no(prest.regTrib);
  const serv = no(dps.serv);
  const cServ = no(serv.cServ);
  const locPrest = no(serv.locPrest);
  const valoresDps = no(dps.valores);
  const trib = no(valoresDps.trib);
  const tribMun = no(trib.tribMun);
  const tribFed = no(trib.tribFed);
  const piscofins = no(tribFed.piscofins);
  const totTrib = no(trib.totTrib);
  const valoresNfse = no(inf.valores);
  const descontos = no(valoresDps.vDescCondIncond);
  const tpAmb = txt(dps.tpAmb);

  // Nome do município como no portal ("Caçapava do Sul / RS"): o nome com acento vem do próprio XML quando o código
  // é o do local de emissão, da prestação ou da incidência; senão, do cadastro de municípios.
  const nomesXml = new Map<string, string>();
  for (const [cod, nome] of [
    [txt(locPrest.cLocPrestacao), txt(inf.xLocPrestacao)],
    [txt(inf.cLocIncid), txt(inf.xLocIncid)],
    [txt(dps.cLocEmi) ?? txt(emitEnd.cMun), txt(inf.xLocEmi)],
  ] as const) if (cod && nome) nomesXml.set(cod, nome);
  const municipio: Municipio = async (cod) => {
    if (!cod) return null;
    const xmlNome = nomesXml.get(cod);
    const cadastro = xmlNome ? null : await nomeMun(cod);
    if (cadastro && cadastro !== cod) return cadastro.includes("/") ? cadastro : `${cadastro} / ${UF_IBGE[cod.slice(0, 2)] ?? TRACO}`;
    return xmlNome ? `${xmlNome} / ${UF_IBGE[cod.slice(0, 2)] ?? txt(emitEnd.UF) ?? TRACO}` : null;
  };
  const pais = (c: string | null) => (c && c !== "BR" ? c : TRACO);

  const doc = await PDFDocument.create();
  doc.setTitle(`DANFSe ${txt(inf.nNFSe) ?? ""} - ${chave}`);
  doc.setProducer("Teu Emissor");
  const page = doc.addPage([LARGURA_A4, ALTURA_A4]);
  const d = new Desenho(page, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  // CABEÇALHO (faixa cinza de 0,20 a 1,40 cm)
  d.fundo(X0, 0.2, LARGURA, 1.2);
  await desenharLogos(doc, page, opts.logoEmpresa ?? null, opts.posicaoLogo ?? "ao_lado");
  d.centro("DANFSe v2.0", COL[1]!, L2, 0.8, 9, d.negrito);
  d.centro("Documento Auxiliar da NFS-e", COL[1]!, L2, 1.17, 9, d.negrito);
  if (tpAmb === "2") d.centro("NFS-e SEM VALIDADE JURÍDICA", COL[1]!, L2, 1.37, 7, d.negrito, VERMELHO);
  const cTribNac = txt(cServ.cTribNac);
  const ufEmi = txt(emitEnd.UF) ?? UF_IBGE[(txt(dps.cLocEmi) ?? "").slice(0, 2)] ?? null;
  const municipioEmissor = [txt(inf.xLocEmi), ufEmi].filter(Boolean).join(" - ");
  const xDireita = COL[3]! + RECUO;
  if (cTribNac?.slice(0, 2) !== "99" && municipioEmissor) d.texto(d.cabe(`Município: ${municipioEmissor}`, d.normal, 8, 5.0), xDireita, 0.72, 8, d.normal);
  d.texto(`Ambiente Gerador: ${txt(inf.ambGer) ?? TRACO}`, xDireita, 0.96, 6, d.normal);
  d.texto(`Tipo de Ambiente: ${tpAmb ?? TRACO}`, xDireita, 1.2, 6, d.normal);

  // DADOS DA NFS-e (rótulos 7 pt em caixa alta)
  d.linhaDivisoria(1.41);
  d.texto("CHAVE DE ACESSO DA NFS-e", X0 + RECUO, 1.85, 7, d.negrito);
  d.texto(chave || TRACO, X0 + RECUO, 2.13, 7, d.normal);
  d.y = 2.29;
  d.campo("NÚMERO DA NFS-e", txt(inf.nNFSe) ?? TRACO, COL[0]!, L1, { grande: true });
  d.campo("COMPETÊNCIA DA NFS-e", dataHora(txt(dps.dCompet)), COL[1]!, L1, { grande: true });
  d.campo("DATA E HORA DA EMISSÃO DA NFS-e", dataHora(txt(inf.dhProc)), COL[2]!, L1, { grande: true });
  d.y = 3.0;
  d.campo("NÚMERO DA DPS", txt(dps.nDPS) ?? TRACO, COL[0]!, L1, { grande: true });
  d.campo("SÉRIE DA DPS", txt(dps.serie) ?? TRACO, COL[1]!, L1, { grande: true });
  d.campo("DATA E HORA DA EMISSÃO DA DPS", dataHora(txt(dps.dhEmi)), COL[2]!, L1, { grande: true });
  d.y = 3.71;
  d.fundo(COL[0]!, 3.71, L1, 0.71);
  d.campo("EMITENTE DA NFS-e", opcao(OPCOES.tpEmit, txt(dps.tpEmit)), COL[0]!, L1, { grande: true });
  d.campo("SITUAÇÃO DA NFS-e", opcao(OPCOES.cStat, txt(inf.cStat)), COL[1]!, L1, { grande: true, max: 40 });
  d.campo("FINALIDADE", opcao(OPCOES.finNFSe, txt(dps.finNFSe) ?? txt(no(dps.IBSCBS).finNFSe)), COL[2]!, L1, { grande: true, max: 40 });

  // QR Code (1,59 cm em 17,36 / 1,58) e o texto da consulta, 6 pt alinhado à esquerda
  const qr = QRCode.create(URL_CONSULTA + chave, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const lado = 1.59;
  const modulo = (lado * CM) / n;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) page.drawRectangle({ x: 17.36 * CM + c * modulo, y: ALTURA_A4 - 1.58 * CM - (r + 1) * modulo, width: modulo, height: modulo, color: PRETO });
    }
  }
  d.texto("A autenticidade desta NFS-e pode ser verificada", xDireita, 3.48, 6, d.normal);
  d.texto("pela leitura deste código QR ou pela consulta da", xDireita, 3.72, 6, d.normal);
  d.texto("chave de acesso no portal nacional da NFS-e", xDireita, 3.96, 6, d.normal);

  // PRESTADOR / FORNECEDOR
  d.y = 4.43;
  const pr = await pessoa(prest, municipio, { nome: txt(emit.xNome), end: emitEnd });
  if (pr.fone === TRACO && txt(emit.fone)) pr.fone = String(emit.fone);
  if (pr.email === TRACO && txt(emit.email)) pr.email = String(emit.email);
  if (pr.municipio === TRACO && municipioEmissor) pr.municipio = municipioEmissor.replace(" - ", " / ");
  d.tituloBloco("PRESTADOR / FORNECEDOR");
  d.campo("CNPJ / CPF / NIF", pr.doc, COL[1]!, L1);
  d.campo("Indicador Municipal (Inscrição)", pr.im, COL[2]!, L1);
  d.campo("Telefone", pr.fone, COL[3]!, L1);
  d.y += LINHA;
  d.campo("Nome / Nome Empresarial", pr.nome, COL[0]!, L2, { max: 80 });
  d.campo("Município / Sigla UF", pr.municipio, COL[2]!, L1, { max: 37 });
  d.campo("Código IBGE / CEP", pr.ibgeCep, COL[3]!, L1);
  d.y += LINHA;
  d.campo("Endereço", pr.endereco, COL[0]!, L2, { max: 80 });
  d.campo("E-mail", pr.email, COL[2]!, L2, { max: 80 });
  d.y += LINHA;
  d.campo("Simples Nacional na Data de Competência", opcao(OPCOES.opSimpNac, txt(regTrib.opSimpNac)), COL[0]!, L1);
  d.campo("Regime de Apuração Tributária pelo SN", opcao(OPCOES.regApTribSN, txt(regTrib.regApTribSN)), COL[1]!, L2, { max: 80 });
  d.y += LINHA;

  // TOMADOR / ADQUIRENTE
  const toma = no(dps.toma);
  if (Object.keys(toma).length) {
    const tm = await pessoa(toma, municipio);
    d.tituloBloco("TOMADOR / ADQUIRENTE");
    d.campo("CNPJ / CPF / NIF", tm.doc, COL[1]!, L1);
    d.campo("Indicador Municipal (Inscrição)", tm.im, COL[2]!, L1);
    d.campo("Telefone", tm.fone, COL[3]!, L1);
    d.y += LINHA;
    d.campo("Nome / Nome Empresarial", tm.nome, COL[0]!, L2, { max: 80 });
    d.campo("Município / Sigla UF", tm.municipio, COL[2]!, L1, { max: 37 });
    d.campo("Código IBGE / CEP", tm.ibgeCep, COL[3]!, L1);
    d.y += LINHA;
    d.campo("Endereço", tm.endereco, COL[0]!, L2, { max: 80 });
    d.campo("E-mail", tm.email, COL[2]!, L2, { max: 80 });
    d.y += LINHA;
  } else d.textoFixo("TOMADOR / ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e");

  // DESTINATÁRIO
  const dest = no(dps.dest ?? no(dps.IBSCBS).dest);
  if (Object.keys(dest).length) {
    const ds = await pessoa(dest, municipio);
    d.tituloBloco("DESTINATÁRIO DA OPERAÇÃO");
    d.campo("CNPJ / CPF / NIF", ds.doc, COL[1]!, L1);
    d.campo("Telefone", ds.fone, COL[3]!, L1);
    d.y += LINHA;
    d.campo("Nome / Nome Empresarial", ds.nome, COL[0]!, L2, { max: 80 });
    d.campo("Município / Sigla UF", ds.municipio, COL[2]!, L1, { max: 37 });
    d.campo("Código IBGE / CEP", ds.ibgeCep, COL[3]!, L1);
    d.y += LINHA;
  } else d.textoFixo("DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e");

  // INTERMEDIÁRIO
  const interm = no(dps.interm);
  if (Object.keys(interm).length) {
    const it = await pessoa(interm, municipio);
    d.tituloBloco("INTERMEDIÁRIO DA OPERAÇÃO");
    d.campo("CNPJ / CPF / NIF", it.doc, COL[1]!, L1);
    d.campo("Indicador Municipal (Inscrição)", it.im, COL[2]!, L1);
    d.campo("Telefone", it.fone, COL[3]!, L1);
    d.y += LINHA;
    d.campo("Nome / Nome Empresarial", it.nome, COL[0]!, L2, { max: 80 });
    d.campo("Município / Sigla UF", it.municipio, COL[2]!, L1, { max: 37 });
    d.campo("Código IBGE / CEP", it.ibgeCep, COL[3]!, L1);
    d.y += LINHA;
  } else d.textoFixo("INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e");

  // SERVIÇO PRESTADO
  d.tituloBloco("SERVIÇO PRESTADO");
  const cTribMun = txt(no(cServ.cTribMun)["#text"] ?? cServ.cTribMun);
  d.campo("Código de Tributação Nacional/Municipal", `${codigoTrib(cTribNac)} / ${cTribMun ?? TRACO}`, COL[1]!, L1);
  d.campo("Código da NBS", codigoNbs(txt(cServ.cNBS)), COL[2]!, L1);
  const localPrest = (await municipio(txt(locPrest.cLocPrestacao))) ?? txt(inf.xLocPrestacao) ?? TRACO;
  d.campo("Local da Prestação / Sigla UF / País", `${localPrest} / ${pais(txt(locPrest.cPaisPrestacao))}`, COL[3]!, L1, { max: 42 });
  const descTrib = txt(inf.xTribMun) ?? txt(inf.xTribNac) ?? TRACO;
  d.texto(d.cabe(descTrib, d.normal, 7, LARGURA, 170), X0 + RECUO, d.y + 0.96, 7, d.normal);
  d.texto("Descrição do Serviço", X0 + RECUO, d.y + 1.35, 6, d.negrito);
  d.y += 1.33 + d.paragrafo(txt(cServ.xDescServ) ?? TRACO, X0, LARGURA, d.y + 1.33, 2.4) + 0.16;

  // TRIBUTAÇÃO MUNICIPAL
  if (Object.keys(tribMun).length) {
    d.tituloBloco("TRIBUTAÇÃO MUNICIPAL (ISSQN)");
    const incid = (await municipio(txt(inf.cLocIncid))) ?? txt(inf.xLocIncid) ?? TRACO;
    d.campo("Tipo de Tributação do ISSQN", opcao(OPCOES.tribISSQN, txt(tribMun.tribISSQN)), COL[1]!, L1);
    d.campo("Município / Sigla UF / País de Incidência do ISSQN", `${incid} / ${pais(txt(tribMun.cPaisResult))}`, COL[2]!, L2, { max: 42 });
    d.y += LINHA;
    const exig = no(tribMun.exigSusp);
    const bm = no(tribMun.BM);
    if (txt(tribMun.tpImunidade) || txt(exig.tpSusp) || (txt(regTrib.regEspTrib) ?? "0") !== "0") {
      d.campo("Regime Especial de Tributação do ISSQN", opcao(OPCOES.regEspTrib, txt(regTrib.regEspTrib)), COL[0]!, L1);
      d.campo("Tipo de Imunidade do ISSQN", opcao(OPCOES.tpImunidade, txt(tribMun.tpImunidade)), COL[1]!, L1, { max: 40 });
      d.campo("Suspensão da Exigibilidade do ISSQN", opcao(OPCOES.tpSusp, txt(exig.tpSusp)), COL[2]!, L1, { max: 40 });
      d.campo("Número Processo Suspensão", txt(exig.nProcesso) ?? TRACO, COL[3]!, L1);
      d.y += LINHA;
    }
    if (txt(valoresNfse.tpBM) || txt(valoresNfse.vCalcBM) || txt(valoresDps.vDedRed) || txt(descontos.vDescIncond)) {
      d.campo("Benefício Municipal", opcao(OPCOES.tpBM, txt(valoresNfse.tpBM)), COL[0]!, L1, { max: 40 });
      d.campo("Cálculo do BM", moeda(txt(valoresNfse.vCalcBM) ?? txt(bm.vRedBCBM)), COL[1]!, L1);
      d.campo("Total Deduções/Reduções", moeda(txt(no(valoresDps.vDedRed).vDR) ?? txt(valoresNfse.vCalcDR)), COL[2]!, L1);
      d.campo("Desconto Incondicionado", moeda(txt(descontos.vDescIncond)), COL[3]!, L1);
      d.y += LINHA;
    }
    d.campo("BC ISSQN", moeda(txt(valoresNfse.vBC)), COL[0]!, L1);
    d.campo("Alíquota Aplicada", percentual(txt(valoresNfse.pAliqAplic)), COL[1]!, L1);
    d.campo("Retenção do ISSQN", opcao(OPCOES.tpRetISSQN, txt(tribMun.tpRetISSQN)), COL[2]!, L1);
    d.campo("ISSQN Apurado", moeda(txt(valoresNfse.vISSQN)), COL[3]!, L1);
    d.y += LINHA;
  } else d.textoFixo("TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN");

  // TRIBUTAÇÃO FEDERAL (EXCETO CBS)
  d.tituloBloco("TRIBUTAÇÃO FEDERAL (EXCETO CBS)");
  const tpRetPC = txt(piscofins.tpRetPisCofins);
  const vPis = txt(piscofins.vPis);
  const vCofins = txt(piscofins.vCofins);
  const vCsll = txt(tribFed.vRetCSLL);
  // PIS, COFINS e CSLL retidos (na v1.01 em diante o vRetCSLL já é a soma dos três)
  const ret = contribuicoesRetidas({ tpRet: tpRetPC, vPis, vCofins, vRetCSLL: vCsll, base: txt(piscofins.vBCPisCofins) ?? txt(no(valoresDps.vServPrest).vServ) });
  const partesRet = [ret.pis, ret.cofins, ret.csll];
  const contribRetidas = partesRet.some((v) => v) ? partesRet.reduce((s, v) => s.plus(lerValor(v ?? "0")), lerValor("0")).toFixed(2) : null;
  d.campo("IRRF", moeda(txt(tribFed.vRetIRRF)), COL[1]!, L1);
  d.campo("Contribuição Previdenciária - Retida", moeda(txt(tribFed.vRetCP)), COL[2]!, L1);
  d.campo("Contribuições Sociais - Retidas", moeda(contribRetidas), COL[3]!, L1);
  d.y += LINHA;
  const competencia = txt(dps.dCompet) ?? "";
  if (competencia < "2027-01-01") {
    d.campo("PIS - Débito Apuração Própria", tpRetPC === "1" ? moeda("0") : moeda(vPis), COL[0]!, L1);
    d.campo("COFINS - Débito Apuração Própria", tpRetPC === "1" ? moeda("0") : moeda(vCofins), COL[1]!, L1);
    d.campo("Descrição Contrib. Sociais - Retidas", opcao(OPCOES.tpRetPisCofins, tpRetPC), COL[2]!, L2, { max: 35 });
    d.y += LINHA;
  }

  // TRIBUTAÇÃO IBS/CBS: o portal mostra o quadro inteiro, com "-" onde a nota não traz o valor
  const ibscbs = no(inf.IBSCBS);
  const vIbsCbs = no(ibscbs.valores);
  const vUf = no(vIbsCbs.uf);
  const vMun = no(vIbsCbs.mun);
  const vFed = no(vIbsCbs.fed);
  const totCIBS = no(ibscbs.totCIBS);
  const gIBS = no(totCIBS.gIBS);
  const gCBS = no(totCIBS.gCBS);
  const gTribSN = no(totCIBS.gTribSN);
  const ibscbsDps = no(dps.IBSCBS);
  const tribDps = no(no(ibscbsDps.valores).trib);
  const gIbsCbsDps = no(tribDps.gIBSCBS);
  const sn = Object.keys(gTribSN).length > 0;
  const juntar = (...v: (string | null)[]) => v.map((x) => x ?? TRACO).join(" / ");
  const cLocIncidIbs = txt(ibscbs.cLocalidadeIncid);
  const vServ = txt(no(valoresDps.vServPrest).vServ);
  const bcIbsCbs = sn ? txt(vIbsCbs.vReceitaBrutaSN) : txt(vIbsCbs.vBC);
  const exclusoes = bcIbsCbs && vServ && !sn ? lerValor(vServ).minus(lerValor(bcIbsCbs)).toFixed(2) : (txt(vIbsCbs.vCalcReeRepRes) ?? "0");
  d.tituloBloco("TRIBUTAÇÃO IBS/CBS");
  d.campo("CST / cClassTrib", juntar(txt(gIbsCbsDps.CST) ?? txt(tribDps.CST), txt(gIbsCbsDps.cClassTrib) ?? txt(tribDps.cClassTrib)), COL[1]!, L1);
  d.campo(
    "Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF",
    juntar(txt(ibscbsDps.cIndOp), cLocIncidIbs, txt(ibscbs.xLocalidadeIncid), cLocIncidIbs ? (UF_IBGE[cLocIncidIbs.slice(0, 2)] ?? null) : null),
    COL[2]!, L2, { max: 90 },
  );
  d.y += LINHA;
  d.campo("Exclusões e Reduções da Base de Cálculo", moeda(exclusoes), COL[0]!, L1);
  d.campo("Base de Cálculo Após Exclusões e Reduções", moeda(bcIbsCbs), COL[1]!, L1);
  const pct = (v: unknown) => (txt(v) ? percentual(txt(v)) : null);
  d.campo("Red. Alíquota IBS / Red. Alíquota CBS", juntar(pct(vUf.pRedAliqUF), pct(vMun.pRedAliqMun), pct(vFed.pRedAliqCBS)), COL[2]!, L1);
  d.campo("Alíquota - IBS UF / IBS Mun", sn ? juntar(pct(gTribSN.pIBSSN)) : juntar(pct(vUf.pIBSUF), pct(vMun.pIBSMun)), COL[3]!, L1);
  d.y += LINHA;
  d.campo("Alíq. Efetiva Municipal - IBS", percentual(txt(vMun.pAliqEfetMun)), COL[0]!, L1);
  d.campo("Valor Apurado Municipal - IBS", moeda(txt(no(gIBS.gIBSMunTot).vIBSMun)), COL[1]!, L1);
  d.campo("Alíq. Efetiva Estadual - IBS", percentual(txt(vUf.pAliqEfetUF)), COL[2]!, L1);
  d.campo("Valor Apurado Estadual - IBS", moeda(txt(no(gIBS.gIBSUFTot).vIBSUF)), COL[3]!, L1);
  d.y += LINHA;
  d.campo("Valor Total Apurado - IBS", moeda(sn ? txt(gTribSN.vIBSSN) : txt(gIBS.vIBSTot)), COL[0]!, L1);
  d.campo("Alíquota - CBS", percentual(sn ? txt(gTribSN.pCBSSN) : txt(vFed.pCBS)), COL[1]!, L1);
  d.campo("Alíquota Efetiva - CBS", percentual(txt(vFed.pAliqEfetCBS)), COL[2]!, L1);
  d.campo("Valor Total Apurado - CBS", moeda(sn ? txt(gTribSN.vCBSSN) : txt(gCBS.vCBS)), COL[3]!, L1);
  d.y += LINHA;

  // VALOR TOTAL DA NFS-e
  d.tituloBloco("VALOR TOTAL DA NFS-e");
  d.campo("VALOR DA OPERAÇÃO / SERVIÇO", moeda(vServ), COL[1]!, L1);
  d.campo("Desconto Incondicionado", moeda(txt(descontos.vDescIncond)), COL[2]!, L1);
  d.campo("Desconto Condicionado", moeda(txt(descontos.vDescCond)), COL[3]!, L1);
  d.y += LINHA;
  const [vIbs, vCbs] = sn ? [txt(gTribSN.vIBSSN), txt(gTribSN.vCBSSN)] : [txt(gIBS.vIBSTot), txt(gCBS.vCBS)];
  const totIbsCbs = lerValor(vIbs ?? "0").plus(lerValor(vCbs ?? "0")).toFixed(2);
  d.campo("Total das Retenções (ISSQN / Federais)", moeda(txt(valoresNfse.vTotalRet)), COL[0]!, L1);
  d.campo("VALOR LÍQUIDO DA NFS-e", moeda(txt(valoresNfse.vLiq)), COL[1]!, L1);
  d.campo("Total do IBS/CBS", moeda(totIbsCbs), COL[2]!, L1);
  // como no portal: sem o grupo IBS/CBS na nota, este campo sai R$ 0,00
  d.fundo(COL[3]!, d.y + 0.005, L1, 0.67);
  d.campo("VALOR LÍQUIDO DA NFS-e + IBS/CBS", moeda(txt(totCIBS.vTotNF) ?? "0"), COL[3]!, L1);
  d.y += LINHA;

  // INFORMAÇÕES COMPLEMENTARES (sem fundo cinza)
  d.linhaDivisoria(d.y);
  d.texto("INFORMAÇÕES COMPLEMENTARES", X0 + RECUO, d.y + 0.3, 7, d.negrito);
  const ic = no(serv.infoCompl);
  const subst = no(dps.subst);
  const partes = [
    ["Inf. Cont.:", txt(ic.xInfComp)],
    ["NFS-e Subst.:", txt(subst.chSubstda)],
    ["Doc. Ref.:", txt(ic.docRef)],
    ["Cod. Obra:", txt(no(serv.obra).cObra)],
    ["Insc. Imob.:", txt(no(serv.obra).inscImobFisc)],
    ["Cod. Evt.:", txt(no(serv.atvEvento).idAtvEvt)],
    ["Doc. Tec.:", txt(ic.idDocTec)],
    ["Núm. Ped.:", txt(ic.xPed)],
    ["Item Ped.:", txt(ic.xItemPed)],
    ["Inf. A. T. Mun.:", txt(inf.xOutInf)],
  ].filter(([, v]) => v).map(([r, v]) => `${r} ${v}`);
  let totais: string;
  if (txt(totTrib.pTotTribSN)) totais = `Simples Nacional: ${percentual(txt(totTrib.pTotTribSN))};`;
  else if (Object.keys(no(totTrib.vTotTrib)).length) {
    const v = no(totTrib.vTotTrib);
    totais = `Federais: ${moeda(txt(v.vTotTribFed))}; Estaduais: ${moeda(txt(v.vTotTribEst))}; Municipais: ${moeda(txt(v.vTotTribMun))};`;
  } else if (Object.keys(no(totTrib.pTotTrib)).length) {
    const p = no(totTrib.pTotTrib);
    totais = `Federais: ${percentual(txt(p.pTotTribFed))}; Estaduais: ${percentual(txt(p.pTotTribEst))}; Municipais: ${percentual(txt(p.pTotTribMun))};`;
  } else totais = "Federais: -; Estaduais: -; Municipais: -;";
  // o portal deixa uma linha (das informações do contribuinte) antes dos totais
  const FIM = 27.9;
  let sup = d.y + 0.4;
  sup += partes.length ? d.paragrafo(partes.join(" | "), X0, LARGURA, sup, Math.max(0.3, FIM - 0.3 - sup)) : 0.3;
  d.paragrafo(`Totais aproximados dos Tributos cfe. Lei n° 12.741/2012: ${totais}`, X0, LARGURA, sup, Math.max(0.3, FIM - sup));

  // RODAPÉ: canhoto de cientificação e moldura da página inteira
  for (const [esq, larg, rotulo] of [[0.3, 5.12, "DATA CIENTIFICAÇÃO:"], [5.42, 5.1, "IDENTIFICAÇÃO E ASSINATURA"], [10.52, 10.2, "N° NFS-e / CHAVE NFS-e"]] as const) {
    d.caixa(esq, 28.07, larg, 0.71);
    d.texto(rotulo, esq + 0.16, 28.34, 6, d.negrito);
  }
  d.texto(`${txt(inf.nNFSe) ?? TRACO} / ${chave || TRACO}`, 10.66, 28.61, 7, d.normal);
  d.caixa(0.18, 0.18, 20.64, 29.35);

  // marca d'água de cancelamento/substituição
  if (opts.situacao === "cancelada" || opts.situacao === "substituida") {
    const marca = opts.situacao === "cancelada" ? "CANCELADA" : "SUBSTITUÍDA";
    const tam = 90;
    const w = d.negrito.widthOfTextAtSize(limpo(marca), tam);
    page.drawText(limpo(marca), { x: LARGURA_A4 / 2 - (w / 2) * Math.cos(Math.PI / 4), y: ALTURA_A4 / 2 - (w / 2) * Math.sin(Math.PI / 4), size: tam, font: d.normal, color: CINZA_MARCA, rotate: degrees(45), opacity: 0.6 });
  }

  return Buffer.from(await doc.save());
}
