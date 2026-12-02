import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import forge from "node-forge";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { assinarCampo, conferirAssinaturas, prepararCampos } from "@/lib/assinatura/pades";
import { relatorioPdf } from "@/lib/relatorios/exportar";

/** AC de teste + certificado do titular assinado por ela (como uma cadeia ICP-Brasil, em miniatura). */
function cadeia(cn: string) {
  const novo = (sujeito: string, emissor: string, chavePub: forge.pki.rsa.PublicKey, chaveAss: forge.pki.rsa.PrivateKey, ac: boolean) => {
    const c = forge.pki.createCertificate();
    c.publicKey = chavePub;
    c.serialNumber = `01${Math.floor(Math.random() * 1e9).toString(16)}`;
    c.validity.notBefore = new Date(Date.now() - 86_400_000);
    c.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
    c.setSubject([{ name: "commonName", value: sujeito }, { name: "countryName", value: "BR" }]);
    c.setIssuer([{ name: "commonName", value: emissor }, { name: "countryName", value: "BR" }]);
    c.setExtensions([{ name: "basicConstraints", cA: ac }]);
    c.sign(chaveAss, forge.md.sha256.create());
    return c;
  };
  const kAc = forge.pki.rsa.generateKeyPair(2048);
  const ac = novo("AC TESTE", "AC TESTE", kAc.publicKey, kAc.privateKey, true);
  const k = forge.pki.rsa.generateKeyPair(2048);
  const titular = novo(cn, "AC TESTE", k.publicKey, kAc.privateKey, false);
  return { chavePem: forge.pki.privateKeyToPem(k.privateKey), certificadosPem: [forge.pki.certificateToPem(titular), forge.pki.certificateToPem(ac)] };
}

function temPdfsig(): boolean {
  try {
    execFileSync("pdfsig", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("assinatura PAdES do relatório", () => {
  it("assina duas vezes (empresa e contador) sem invalidar a primeira", async () => {
    const d = await PDFDocument.create();
    d.addPage().drawText("Faturamento mensal", { x: 50, y: 700 });
    const { bytes, campos } = await prepararCampos(await d.save(), ["Empresa", "Contador"]);
    expect(campos).toHaveLength(2);

    const um = assinarCampo(bytes, campos[0]!, { ...cadeia("EMPRESA TESTE LTDA:12345678000199"), nome: "EMPRESA TESTE LTDA", motivo: "Confirmo o faturamento" });
    const dois = assinarCampo(um, campos[1]!, { ...cadeia("JOSE CONTADOR:12345678901"), nome: "JOSE CONTADOR", motivo: "Contador responsável, CRC RS-000000" });

    // a 2ª revisão começa exatamente onde a 1ª terminou: os bytes assinados antes continuam iguais
    expect(Buffer.from(dois.subarray(0, um.length)).equals(Buffer.from(um))).toBe(true);
    const { assinaturas, faixas } = conferirAssinaturas(dois);
    expect(assinaturas).toBe(2);
    expect(faixas[0]![2]! + faixas[0]![3]!).toBe(um.length);
    expect(faixas[1]![2]! + faixas[1]![3]!).toBe(dois.length);

    // o PDF continua abrindo
    const lido = await PDFDocument.load(dois);
    expect(lido.getPageCount()).toBe(1);

    if (temPdfsig()) {
      const arq = join(mkdtempSync(join(tmpdir(), "pades-")), "assinado.pdf");
      writeFileSync(arq, dois);
      let saida = "";
      try {
        saida = execFileSync("pdfsig", [arq], { encoding: "utf8" });
      } catch (e) {
        // pdfsig sai com erro quando o certificado não é de AC confiável (a nossa é de teste); a saída vem igual
        saida = String((e as { stdout?: string }).stdout ?? "");
      }
      expect(saida.match(/Signature is Valid/g)?.length).toBe(2);
      expect(saida).toContain("ETSI.CAdES.detached");
      expect(saida).toMatch(/Total document signed/);
    }
  }, 30_000);

  it("relatório de faturamento com o quadro de assinaturas sai assinado só pelo contador quando a empresa não tem certificado", async () => {
    const base = await relatorioPdf(
      { titulo: "Faturamento mensal", subtitulo: "EMPRESA TESTE · ano 2026", colunas: [{ rotulo: "Mês" }, { rotulo: "Faturado", tipo: "valor" }], linhas: [["janeiro/2026", "1234.56"]], total: ["Total 2026", "1234.56"], vazio: "" },
      { geradoEm: "01/12/2026 20:00", geradoPor: "José", ambiente: "PRODUÇÃO RESTRITA" },
      { itens: [{ papel: "Contador responsável", nome: "JOSÉ CONTADOR", detalhe: "CRC RS-000000/O · assinado em 01/12/2026 20:00" }], avisos: ["Documento assinado digitalmente com certificado ICP-Brasil."] },
    );
    const { bytes, campos } = await prepararCampos(base, ["Contador"]);
    const pdf = assinarCampo(bytes, campos[0]!, { ...cadeia("JOSE CONTADOR:12345678901"), nome: "JOSÉ CONTADOR", motivo: "Contador responsável" });
    const { faixas } = conferirAssinaturas(pdf);
    expect(faixas).toHaveLength(1);
    expect(faixas[0]![2]! + faixas[0]![3]!).toBe(pdf.length);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  }, 30_000);
});
