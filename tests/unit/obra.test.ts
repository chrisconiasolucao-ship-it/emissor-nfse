import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { consultarCep } from "@/lib/empresa/consulta-cep";
import { montarDps, type DadosDps, type LeiauteDps } from "@/lib/nfse/dps-builder";
import { lerNfse } from "@/lib/nfse/nfse-parser";
import { colunaObra, conferirObra, exigeObra, obraDoFormulario, textoObra, type Obra } from "@/lib/nfse/obra";

const XSD: Record<LeiauteDps, string> = { "1.00": "xsd/DPS_v1.00.xsd", "1.01": "xsd-v1.01/DPS_v1.01.xsd", "1.02": "xsd-v1.02/DPS_v1.02.xsd" };
function validar(xml: string, l: LeiauteDps): string {
  const arq = join(mkdtempSync(join(tmpdir(), "obra-")), "dps.xml");
  writeFileSync(arq, xml);
  try {
    execFileSync("xmllint", ["--noout", "--schema", resolve(__dirname, "../fixtures", XSD[l]), arq], { stdio: "pipe" });
    return "ok";
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? e);
  }
}

const cno: Obra = { tipo: "cno", cno: "900123456789", inscricaoImobiliaria: null };
const endereco: Obra = { tipo: "endereco", cep: "96400000", logradouro: "RUA A & B", numero: "10", complemento: "FUNDOS", bairro: "CENTRO", inscricaoImobiliaria: "123.45" };
// MEI, instalação de placa solar, como a nota rejeitada com E0370
const dps = (leiaute: LeiauteDps, obra: Obra | null, codigo = "070201"): DadosDps => ({
  ambiente: "producao", leiaute, emitidaEm: new Date("2026-12-22T15:00:00Z"), serie: "900", numero: 1, competencia: "2026-12-01",
  prestador: { cnpj: "11222333000181", codMunicipio: "4301602", opSimpNac: 2 },
  tomador: { tipoDocumento: "CNPJ", documento: "11222333000181", nome: "CLUBE DE TESTE" },
  servico: { codMunicipioPrestacao: "4301602", codigoTributacaoNacional: codigo, codigoNbs: "101061900", descricao: "Instalação de placa solar.", obra },
  valores: { valorServico: "12000.00", issRetido: false },
});

describe("dados da obra na DPS (E0370)", () => {
  for (const l of ["1.00", "1.01", "1.02"] as const) {
    it(`CNO e endereço são válidos no esquema ${l} e voltam iguais na leitura do XML`, () => {
      for (const o of [cno, endereco]) {
        const { xml } = montarDps(dps(l, o));
        expect(validar(xml, l)).toBe("ok");
        expect(lerNfse(xml).servico.obra).toEqual(o);
      }
    });
  }
  it("sem obra não monta; em código que não é de obra o grupo não vai (E0372)", () => {
    expect(() => montarDps(dps("1.01", null))).toThrow(/Dados da obra/);
    expect(montarDps(dps("1.01", cno, "010601")).xml).not.toContain("<obra>");
    expect(lerNfse(montarDps(dps("1.01", null, "010601")).xml).servico.obra).toBeNull();
  });
});

describe("conferência dos campos", () => {
  it("códigos que exigem", () => {
    expect(exigeObra("070201")).toBe(true);
    expect(exigeObra("07.19.01")).toBe(true);
    expect(exigeObra("070101")).toBe(false);
    expect(exigeObra(null)).toBe(false);
  });
  it("vazio vira null; incompleto diz o que falta", () => {
    expect(conferirObra(null)).toEqual({ obra: null });
    expect(conferirObra({ tipo: "endereco" })).toEqual({ obra: null });
    expect(conferirObra({ tipo: "cno", cno: "123" })).toEqual({ erro: expect.stringMatching(/12 números/) });
    expect(conferirObra({ tipo: "endereco", cep: "9640" })).toEqual({ erro: expect.stringMatching(/CEP/) });
    expect(conferirObra({ tipo: "endereco", cep: "96400-000", logradouro: "Rua A" })).toEqual({ erro: expect.stringMatching(/bairro/) });
  });
  it("lê o formulário, aceita pontuação e usa S/N sem número", () => {
    const f = new FormData();
    f.set("obra_tipo", "cno");
    f.set("obra_cno", "90.012.34567/89");
    expect(obraDoFormulario(f)).toEqual({ obra: cno });
    f.set("obra_tipo", "endereco");
    f.set("obra_cep", "96400-000");
    f.set("obra_logradouro", "Rua A");
    f.set("obra_bairro", "Centro");
    expect(obraDoFormulario(f)).toMatchObject({ obra: { tipo: "endereco", cep: "96400000", numero: "S/N" } });
  });
  it("a coluna só é gravada em serviço de obra", () => {
    expect(colunaObra("010601", cno)).toEqual({});
    expect(colunaObra("070201", cno)).toEqual({ obra: cno });
    expect(textoObra(cno)).toBe("CNO/CEI 90.012.34567/89");
  });
});

describe("consulta do CEP", () => {
  it("traz o código do município; se a primeira base falha, usa a segunda", async () => {
    const via = (async () => Response.json({ logradouro: "Rua X", bairro: "Centro", localidade: "Bagé", uf: "RS", ibge: "4301602" })) as unknown as typeof fetch;
    expect(await consultarCep("96400000", via)).toEqual({ logradouro: "Rua X", bairro: "Centro", cidade: "Bagé", uf: "RS", codMunicipio: "4301602" });
    const reserva = (async (u: string) => (u.includes("viacep") ? Response.json({ erro: true }) : Response.json({ street: "Rua Y", neighborhood: "B", city: "Bagé", state: "RS" }))) as unknown as typeof fetch;
    expect(await consultarCep("96400000", reserva)).toMatchObject({ logradouro: "Rua Y", codMunicipio: null });
    expect(await consultarCep("00000000", (async () => { throw new Error("rede"); }) as unknown as typeof fetch)).toBeNull();
  });
});
