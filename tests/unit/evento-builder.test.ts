import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { montarPedidoCancelamento } from "@/lib/nfse/evento-builder";

// esquema oficial da produção restrita (esquemas-xsd-producao-restrita-20261124.zip, gov.br/nfse)
const XSD = resolve(__dirname, "../fixtures/xsd-v1.01/pedRegEvento_v1.01.xsd");

describe("pedido de cancelamento", () => {
  it("é válido no esquema v1.01 da produção restrita", () => {
    const { xml, id } = montarPedidoCancelamento({
      ambiente: "restrita", cnpjAutor: "11222333000181", chaveAcesso: "43028082150581610001030000000000000126110000000013", codigoMotivo: "1",
      motivo: "Erro na emissão: valor do serviço informado errado", em: new Date("2026-11-26T15:00:00Z"),
    });
    expect(id).toHaveLength(59);
    const dir = mkdtempSync(join(tmpdir(), "evt-"));
    writeFileSync(join(dir, "e.xml"), xml);
    let saida = "";
    try { execFileSync("xmllint", ["--noout", "--schema", XSD, join(dir, "e.xml")], { stdio: "pipe" }); }
    catch (e) { saida = (e as { stderr?: Buffer }).stderr?.toString() ?? String(e); }
    expect(saida).toBe("");
  });
  it("na produção (versao 1.00) segue o esquema novo do evento: Id sem nPedRegEvento (E1235 de 29/11/2026)", () => {
    const { xml } = montarPedidoCancelamento({
      ambiente: "producao", cnpjAutor: "11222333000181", chaveAcesso: "43028082150581610001030000000000000126110000000013", codigoMotivo: "1",
      motivo: "Erro na emissão: valor do serviço informado errado", em: new Date("2026-11-26T15:00:00Z"), versao: "1.00",
    });
    expect(xml).toContain('versao="1.00"');
    expect(xml).toContain('Id="PRE43028082150581610001030000000000000126110000000013101101"');
    expect(xml).not.toContain("nPedRegEvento");
    const dir = mkdtempSync(join(tmpdir(), "evt-"));
    writeFileSync(join(dir, "e.xml"), xml);
    let saida = "";
    try { execFileSync("xmllint", ["--noout", "--schema", XSD, join(dir, "e.xml")], { stdio: "pipe" }); }
    catch (e) { saida = (e as { stderr?: Buffer }).stderr?.toString() ?? String(e); }
    expect(saida).toBe("");
  });
  it("aceita chave de empresa com CNPJ alfanumérico (padrão da chave no XSD)", () => {
    const { xml } = montarPedidoCancelamento({
      ambiente: "producao", cnpjAutor: "11222333000181", chaveAcesso: "430280" + "12ABC34501DE35" + "1".repeat(30), codigoMotivo: "1",
      motivo: "Erro na emissão: valor do serviço informado errado", em: new Date("2026-12-07T15:00:00Z"), versao: "1.01",
    });
    expect(xml).toContain("12ABC34501DE35");
  });
});
