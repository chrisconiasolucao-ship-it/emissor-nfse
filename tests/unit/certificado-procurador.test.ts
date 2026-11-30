import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import forge from "node-forge";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { chaveMestra, cifrarArquivo, cifrarTexto } from "@/lib/crypto/cert-vault";
import { abrirPfx } from "@/lib/crypto/pfx";
import { autorDoPedido, montarPedidoCancelamento } from "@/lib/nfse/evento-builder";

vi.mock("server-only", () => ({}));

/** A1 de teste gerado na hora, com o CN no padrão ICP-Brasil ("NOME:documento"). */
function pfxDeTeste(cn: string, senha = "s"): Buffer {
  const chaves = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = chaves.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
  cert.setSubject([{ name: "commonName", value: cn }]);
  cert.setIssuer([{ name: "commonName", value: "AC TESTE" }]);
  cert.sign(chaves.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], senha, { algorithm: "aes256" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary");
}

const ecpf = pfxDeTeste("JOSE DA SILVA:12345678909");
const ecnpj = pfxDeTeste("ESCRITORIO CONTABIL LTDA:11222333000181");
const chaveB64 = randomBytes(32).toString("base64");

beforeAll(() => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://exemplo.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "x", SUPABASE_SERVICE_ROLE_KEY: "x",
    CERT_MASTER_KEY: chaveB64, WORKER_SECRET: "x".repeat(32), NFSE_AMBIENTE: "restrita",
    SEFIN_BASE_URL: "https://sefin.producaorestrita.nfse.gov.br/SefinNacional", ADN_BASE_URL: "https://adn.producaorestrita.nfse.gov.br/contribuintes",
  });
});

describe("certificado de pessoa física (e-CPF)", () => {
  it("lê o CPF do responsável e não confunde com CNPJ", () => {
    const c = abrirPfx(ecpf, "s");
    expect(c.titular).toBe("JOSE DA SILVA");
    expect(c.cpfTitular).toBe("12345678909");
    expect(c.cnpjTitular).toBeNull();
  });
  it("e-CNPJ continua lendo o CNPJ, sem CPF", () => {
    const c = abrirPfx(ecnpj, "s");
    expect(c.titular).toBe("ESCRITORIO CONTABIL LTDA");
    expect(c.cnpjTitular).toBe("11222333000181");
    expect(c.cpfTitular).toBeNull();
  });
});

describe("autor do pedido de cancelamento", () => {
  it("empresa, responsável e procurador e-CNPJ: o autor é a empresa (CNPJAutor)", () => {
    expect(autorDoPedido({ cnpjEmpresa: "1".repeat(14), origem: "empresa", cpfCertificado: null }).cpfAutor).toBeNull();
    expect(autorDoPedido({ cnpjEmpresa: "1".repeat(14), origem: "responsavel", cpfCertificado: "12345678909" }).cpfAutor).toBeNull();
    expect(autorDoPedido({ cnpjEmpresa: "1".repeat(14), origem: "procurador", cpfCertificado: null }).cpfAutor).toBeNull();
  });
  it("procurador pessoa física: CPFAutor com o CPF dele (o esquema diz que o CPF do autor pode ser o procurador)", () => {
    expect(autorDoPedido({ cnpjEmpresa: "1".repeat(14), origem: "procurador", cpfCertificado: "12345678909" }).cpfAutor).toBe("12345678909");
  });
  it("dá para forçar um ou outro, para testar na produção restrita", () => {
    expect(autorDoPedido({ cnpjEmpresa: "1".repeat(14), origem: "procurador", cpfCertificado: "12345678909", forcar: "empresa" }).cpfAutor).toBeNull();
    expect(autorDoPedido({ cnpjEmpresa: "1".repeat(14), origem: "responsavel", cpfCertificado: "12345678909", forcar: "certificado" }).cpfAutor).toBe("12345678909");
  });
  it("o pedido com CPFAutor é válido no esquema v1.01", () => {
    const { xml } = montarPedidoCancelamento({
      ambiente: "restrita", cnpjAutor: "11222333000181", cpfAutor: "12345678909", chaveAcesso: "43028082150581610001030000000000000126110000000013", codigoMotivo: "1",
      motivo: "Erro na emissão: valor do serviço informado errado", em: new Date("2026-11-26T15:00:00Z"),
    });
    expect(xml).toContain("<CPFAutor>12345678909</CPFAutor>");
    expect(xml).not.toContain("CNPJAutor");
    const dir = mkdtempSync(join(tmpdir(), "evt-"));
    writeFileSync(join(dir, "e.xml"), xml);
    let saida = "";
    try { execFileSync("xmllint", ["--noout", "--schema", resolve(__dirname, "../fixtures/xsd-v1.01/pedRegEvento_v1.01.xsd"), join(dir, "e.xml")], { stdio: "pipe" }); }
    catch (e) { saida = (e as { stderr?: Buffer }).stderr?.toString() ?? String(e); }
    expect(saida).toBe("");
  });
});

/** Supabase falso: guarda as consultas e responde por tabela. */
function dbFalso(tabelas: Record<string, Record<string, unknown> | null>, arquivo: Buffer) {
  const lidas: string[] = [];
  return {
    lidas,
    db: {
      from: (t: string) => {
        lidas.push(t);
        const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: tabelas[t] ?? null, error: null }) };
        return q;
      },
      storage: { from: () => ({ download: async () => ({ data: new Blob([new Uint8Array(arquivo)]), error: null }) }) },
    } as never,
  };
}

describe("qual certificado a empresa usa", () => {
  const chave = () => chaveMestra(chaveB64);
  const linha = (pfx: Buffer, extra: Record<string, unknown> = {}) => {
    const { meta } = cifrarArquivo(pfx, chave(), 1);
    return { storage_path: "x", pfx_cripto: meta, senha_cripto: cifrarTexto("s", chave(), 1), sha256: abrirPfx(pfx, "s").sha256, ...extra };
  };
  // o arquivo cifrado precisa casar com o meta: cifra uma vez e usa os dois
  const preparar = (pfx: Buffer, extra: Record<string, unknown> = {}) => {
    const { arquivo, meta } = cifrarArquivo(pfx, chave(), 1);
    return { arquivo, linha: { ...linha(pfx, extra), pfx_cripto: meta } };
  };

  it("padrão (proprio): usa o certificado guardado na empresa", async () => {
    const { arquivo, linha: l } = preparar(ecnpj, { tipo: "empresa" });
    const f = dbFalso({ empresa: { certificado_uso: "proprio", certificado_conta_id: null }, certificado: l }, arquivo);
    const { abrirCertificadoDaEmpresa } = await import("@/lib/fila/portas-supabase");
    const r = await abrirCertificadoDaEmpresa(f.db, "e");
    expect(r.origem).toBe("empresa");
    expect(f.lidas).toContain("certificado");
    expect(f.lidas).not.toContain("certificado_conta");
  });
  it("responsável legal: o certificado próprio é um e-CPF", async () => {
    const { arquivo, linha: l } = preparar(ecpf, { tipo: "responsavel" });
    const f = dbFalso({ empresa: { certificado_uso: "proprio", certificado_conta_id: null }, certificado: l }, arquivo);
    const { abrirCertificadoDaEmpresa } = await import("@/lib/fila/portas-supabase");
    const r = await abrirCertificadoDaEmpresa(f.db, "e");
    expect(r.origem).toBe("responsavel");
    expect(r.aberto.cpfTitular).toBe("12345678909");
  });
  it("procurador: usa o certificado da conta escolhido na empresa", async () => {
    const { arquivo, linha: l } = preparar(ecnpj);
    const f = dbFalso({ empresa: { certificado_uso: "procurador", certificado_conta_id: "c1" }, certificado_conta: l }, arquivo);
    const { abrirCertificadoDaEmpresa } = await import("@/lib/fila/portas-supabase");
    const r = await abrirCertificadoDaEmpresa(f.db, "e");
    expect(r.origem).toBe("procurador");
    expect(f.lidas).toContain("certificado_conta");
    expect(f.lidas).not.toContain("certificado");
  });
  it("procurador retirado: a empresa fica sem certificado (o worker pausa)", async () => {
    const f = dbFalso({ empresa: { certificado_uso: "procurador", certificado_conta_id: "c1" }, certificado_conta: null }, Buffer.alloc(0));
    const { abrirCertificadoDaEmpresa } = await import("@/lib/fila/portas-supabase");
    const { SemCertificado } = await import("@/lib/fila/worker");
    await expect(abrirCertificadoDaEmpresa(f.db, "e")).rejects.toBeInstanceOf(SemCertificado);
  });
});
