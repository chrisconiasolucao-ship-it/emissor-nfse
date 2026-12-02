import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { tipoDaImagem } from "@/lib/empresa/logo";
import { dataHora, gerarDanfse, moeda } from "@/lib/nfse/danfse";

const xml = readFileSync(resolve(__dirname, "../fixtures/nfse-170.xml"), "utf8");
const nomes: Record<string, string> = { "4301602": "Bagé / RS" };

/** Imagens do PDF (pdfimages -list): uma linha por imagem desenhada. */
function imagensDoPdf(pdf: Buffer): string[] {
  const arq = join(mkdtempSync(join(tmpdir(), "danfse-")), "d.pdf");
  writeFileSync(arq, pdf);
  return execFileSync("pdfimages", ["-list", arq]).toString().split("\n").slice(2).filter((l) => l.trim() && !/ smask /.test(l));
}

function textoDoPdf(pdf: Buffer): string {
  const arq = join(mkdtempSync(join(tmpdir(), "danfse-")), "d.pdf");
  writeFileSync(arq, pdf);
  return execFileSync("pdftotext", ["-layout", arq, "-"]).toString();
}

describe("DANFSe gerado no sistema (NT 008)", () => {
  it("gera uma página com cabeçalho, chave, tarja de homologação e valores", async () => {
    const pdf = await gerarDanfse(xml, { nomeMunicipio: (c) => nomes[c] ?? null });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const t = textoDoPdf(pdf);
    expect(t).toContain("DANFSe v2.0");
    expect(t).toContain("Documento Auxiliar da NFS-e");
    expect(t).toContain("NFS-e SEM VALIDADE JURÍDICA");
    expect(t).toContain("43016022112223330001810000000000000170260000000001");
    expect(t).toContain("11.222.333/0001-81");
    expect(t).toContain("R$ 1.350,00");
    expect(t).toContain("Totais aproximados dos Tributos");
    expect(t.match(/\f/g)?.length ?? 1).toBeLessThanOrEqual(1);
  });
  it("nota cancelada leva a marca CANCELADA", async () => {
    // texto girado em 45° não sai no pdftotext; confere-se que o desenho a mais está no PDF
    const normal = await gerarDanfse(xml);
    const cancelada = await gerarDanfse(xml, { situacao: "cancelada" });
    expect(cancelada.length).toBeGreaterThan(normal.length);
  });
  it("traz a logomarca colorida da NFS-e no cabeçalho", async () => {
    const img = imagensDoPdf(await gerarDanfse(xml));
    expect(img).toHaveLength(1);
    expect(img[0]).toMatch(/720\s+146\s+(rgb|index)/);
  });
  it("empresa com logo (PNG ou JPG): sai a dela ao lado da logomarca da NFS-e", async () => {
    for (const nome of ["logo-empresa.png", "logo-empresa.jpg"]) {
      const logo = readFileSync(resolve(__dirname, `../fixtures/${nome}`));
      expect(imagensDoPdf(await gerarDanfse(xml, { logoEmpresa: logo }))).toHaveLength(2);
    }
  });
  it("logo no lugar: sai só a logo da empresa", async () => {
    const logo = readFileSync(resolve(__dirname, "../fixtures/logo-empresa.png"));
    const img = imagensDoPdf(await gerarDanfse(xml, { logoEmpresa: logo, posicaoLogo: "no_lugar" }));
    expect(img).toHaveLength(1);
    expect(img[0]).toMatch(/150\s+60\s/);
  });
  it("logo que não é imagem não derruba o PDF: sai a da NFS-e", async () => {
    const img = imagensDoPdf(await gerarDanfse(xml, { logoEmpresa: Buffer.from("não é imagem") }));
    expect(img).toHaveLength(1);
  });
  it("reconhece PNG e JPG pela assinatura do arquivo", () => {
    expect(tipoDaImagem(readFileSync(resolve(__dirname, "../fixtures/logo-empresa.png")))).toBe("png");
    expect(tipoDaImagem(readFileSync(resolve(__dirname, "../fixtures/logo-empresa.jpg")))).toBe("jpg");
    expect(tipoDaImagem(Buffer.from("GIF89a"))).toBeNull();
  });
  it("formata moeda e data como na NT", () => {
    expect(moeda("1350.5")).toBe("R$ 1.350,50");
    expect(moeda(null)).toBe("-");
    expect(dataHora("2026-11-26T15:30:07-03:00")).toBe("26/11/2026 15:30:07");
  });
  it("recusa XML que não é NFS-e", async () => {
    await expect(gerarDanfse("<a/>")).rejects.toThrow(/não é uma NFS-e/);
  });

  it("NFS-e do Simples com IBS/CBS (NT 009) mostra receita bruta e os valores do SN", async () => {
    const comSn = xml
      .replace("</infNFSe>", "<IBSCBS><valores><vReceitaBrutaSN>1350.00</vReceitaBrutaSN></valores><totCIBS><vTotNF>1350.00</vTotNF><gTribSN><pIBSSN>0.10</pIBSSN><vIBSSN>1.35</vIBSSN><pCBSSN>0.90</pCBSSN><vCBSSN>12.15</vCBSSN></gTribSN></totCIBS></IBSCBS></infNFSe>")
      .replace("</infDPS>", "<IBSCBS><cIndOp>100301</cIndOp><valores><trib><CST>200</CST><cClassTrib>200052</cClassTrib></trib></valores></IBSCBS></infDPS>");
    const t = textoDoPdf(await gerarDanfse(comSn));
    expect(t).toContain("200 / 200052");
    expect(t).toContain("R$ 12,15");
    expect(t).toContain("R$ 13,50");
    expect(t).not.toContain("Sem informação de IBS/CBS");
  });
});

describe("DANFSe igual ao do portal nacional (nota 171)", () => {
  const x171 = readFileSync(resolve(__dirname, "../fixtures/nfse-171-portal.xml"), "utf8");
  // o cadastro de municípios guarda o nome sem acento: o do XML tem preferência
  const cadastro = (c: string) => (c === "4302808" ? "CACAPAVA DO SUL / RS" : null);
  it("traz rótulos, nomes de município e textos fixos como no portal", async () => {
    const t = textoDoPdf(await gerarDanfse(x171, { nomeMunicipio: cadastro }));
    for (const s of [
      "Município: Caçapava do Sul - RS", "Ambiente Gerador: 2", "Tipo de Ambiente: 1", "CHAVE DE ACESSO DA NFS-e", "NFS-e MEI",
      "43.02808 / 96.570-000", "DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e", "Código de Tributação Nacional/Municipal",
      "Caçapava do Sul / RS / -", "País de Incidência do ISSQN", "TRIBUTAÇÃO IBS/CBS", "Exclusões e Reduções da Base de Cálculo",
      "Valor Total Apurado - CBS", "VALOR DA OPERAÇÃO / SERVIÇO", "VALOR LÍQUIDO DA NFS-e + IBS/CBS",
      "Totais aproximados dos Tributos cfe. Lei n° 12.741/2012: Federais: -; Estaduais: -; Municipais: -;",
      "DATA CIENTIFICAÇÃO:", "IDENTIFICAÇÃO E ASSINATURA", "171 / 43028082224484359000140000000000017126112735364934",
    ]) expect(t).toContain(s);
    expect(t).not.toContain("CACAPAVA");
    expect(t).not.toContain("Sem informação de IBS/CBS");
  });
});
