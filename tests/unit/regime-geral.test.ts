import { subtrair } from "@/lib/money";
import { calcularNota } from "@/lib/nfse/retencoes";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ehRegimeGeral, opSimpNacDoRegime, pisCofinsProprio, rotuloRegime } from "@/lib/empresa/regime";
import { ErroCadastroDps, SEFIN_V2_PRODUCAO, leiauteDaEmpresa, leiautePadrao, montarDps, urlSefinDoLeiaute, versaoDaDps, totalTributos, type DadosDps } from "@/lib/nfse/dps-builder";
import { montarPedidoCancelamento } from "@/lib/nfse/evento-builder";
import { correlacaoVigente, modoIbsCbsDaEmpresa, resolverIbsCbs, type EntradaIbsCbs } from "@/lib/nfse/ibscbs";

const XSD = resolve(__dirname, "../fixtures/xsd-v1.02/DPS_v1.02.xsd");
const XSD_100 = resolve(__dirname, "../fixtures/xsd/DPS_v1.00.xsd");
const XSD_102 = resolve(__dirname, "../fixtures/xsd-v1.02/DPS_v1.02.xsd");
const XSD_EVT_102 = resolve(__dirname, "../fixtures/xsd-v1.02/pedRegEvento_v1.02.xsd");
function validarXsd(xml: string, xsd = XSD): { ok: boolean; saida: string } {
  const dir = mkdtempSync(join(tmpdir(), "dps-rg-"));
  const arq = join(dir, "dps.xml");
  writeFileSync(arq, xml);
  try {
    return { ok: true, saida: execFileSync("xmllint", ["--noout", "--schema", xsd, arq], { stdio: "pipe" }).toString() };
  } catch (e) {
    return { ok: false, saida: (e as { stderr?: Buffer }).stderr?.toString() ?? String(e) };
  }
}

const ibscbs = { cIndOp: "100301", cst: "000", cClassTrib: "000001", regApIBSCBSSN: null, cAtvSN: null };

const presumido: DadosDps = {
  ambiente: "restrita",
  emitidaEm: new Date("2026-12-17T12:15:00Z"),
  serie: "900",
  numero: 7,
  competencia: "2026-12-01",
  prestador: { cnpj: "11222333000181", codMunicipio: "4301602", opSimpNac: 1, regime: "LUCRO_PRESUMIDO", pTotTrib: { fed: "13.45", est: null, mun: "5" } },
  tomador: {
    tipoDocumento: "CNPJ",
    documento: "11.444.777/0001-61",
    nome: "CLIENTE DE TESTE LTDA",
    endereco: { codMunicipio: "4301602", cep: "96400-000", logradouro: "RUA DAS FLORES", numero: "100", bairro: "CENTRO" },
  },
  servico: { codMunicipioPrestacao: "4301602", codigoTributacaoNacional: "171901", codigoNbs: "113011000", descricao: "Serviços de contabilidade" },
  valores: { valorServico: "1000.00", issRetido: false },
  ibscbs,
};

describe("regime da empresa", () => {
  it("opSimpNac: Presumido/Real = 1 (não optante), MEI = 2, ME/EPP = 3", () => {
    expect(opSimpNacDoRegime("LUCRO_PRESUMIDO")).toBe(1);
    expect(opSimpNacDoRegime("LUCRO_REAL")).toBe(1);
    expect(opSimpNacDoRegime("MEI")).toBe(2);
    expect(opSimpNacDoRegime("ME")).toBe(3);
    expect(opSimpNacDoRegime("EPP")).toBe(3);
    expect(ehRegimeGeral("LUCRO_REAL")).toBe(true);
    expect(ehRegimeGeral("ME")).toBe(false);
    expect(rotuloRegime("LUCRO_PRESUMIDO")).toBe("Lucro Presumido");
    expect(rotuloRegime("EPP")).toBe("EPP");
  });
  it("PIS/COFINS próprios: Presumido 0,65/3, Real 1,65/7,6; só até a competência 12/2026; Simples não tem", () => {
    expect(pisCofinsProprio("LUCRO_PRESUMIDO", "2026-12-01")).toEqual({ cst: "01", pis: "0.65", cofins: "3.00" });
    expect(pisCofinsProprio("LUCRO_REAL", "2026-10-01")).toEqual({ cst: "01", pis: "1.65", cofins: "7.60" });
    expect(pisCofinsProprio("LUCRO_PRESUMIDO", "2027-01-01")).toBeNull();
    expect(pisCofinsProprio("ME", "2026-12-01")).toBeNull();
  });
});

describe("DPS do Regime Normal", () => {
  it("Lucro Presumido 12/2026: não optante, PIS/COFINS próprios, total aproximado e IBS/CBS, válida no XSD", () => {
    const { xml } = montarDps(presumido);
    expect(xml).toContain("<regTrib><opSimpNac>1</opSimpNac><regEspTrib>0</regEspTrib></regTrib>");
    expect(xml).not.toContain("regApTribSN");
    expect(xml).not.toContain("pTotTribSN");
    expect(xml).toContain(
      "<piscofins><CST>01</CST><vBCPisCofins>1000.00</vBCPisCofins><pAliqPis>0.65</pAliqPis><pAliqCofins>3.00</pAliqCofins><vPis>6.50</vPis><vCofins>30.00</vCofins><tpRetPisCofins>0</tpRetPisCofins></piscofins>",
    );
    expect(xml).toContain("<pTotTrib><pTotTribFed>13.45</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>5.00</pTotTribMun></pTotTrib>");
    expect(xml).toContain("<IBSCBS><cIndOp>100301</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS>");
    expect(xml).not.toContain("cAtvSN");
    const v = validarXsd(xml);
    expect(v.saida).not.toMatch(/fails to validate/);
    expect(v.ok).toBe(true);
  });
  it("Lucro Real sem retenção: alíquotas próprias do Real (1,65% e 7,6%)", () => {
    const { xml } = montarDps({ ...presumido, prestador: { ...presumido.prestador, regime: "LUCRO_REAL" } });
    expect(xml).toContain("<pAliqPis>1.65</pAliqPis><pAliqCofins>7.60</pAliqCofins><vPis>16.50</vPis><vCofins>76.00</vCofins><tpRetPisCofins>0</tpRetPisCofins>");
    expect(validarXsd(xml).ok).toBe(true);
  });
  it("Lucro Real com PIS/COFINS/CSLL retidos: débito próprio em vPis/vCofins e a soma dos retidos no vRetCSLL, válida no XSD", () => {
    const { xml } = montarDps({
      ...presumido,
      prestador: { ...presumido.prestador, regime: "LUCRO_REAL" },
      valores: { valorServico: "1000.00", issRetido: false, retencoes: { pis: "0.65", cofins: "3", csll: "1", irrf: "1.5" } },
    });
    expect(xml).toContain("<pAliqPis>1.65</pAliqPis><pAliqCofins>7.60</pAliqCofins><vPis>16.50</vPis><vCofins>76.00</vCofins><tpRetPisCofins>3</tpRetPisCofins>");
    expect(xml).toContain("<vRetIRRF>15.00</vRetIRRF><vRetCSLL>46.50</vRetCSLL>");
    expect(validarXsd(xml).ok).toBe(true);
  });
  it("caso real (nota 5, 29/12/2026): a soma dos campos da Receita dá o mesmo líquido da tela", () => {
    const pct = { pis: "0.65", cofins: "3", csll: "1", irrf: "1.5" };
    const { xml } = montarDps({ ...presumido, valores: { valorServico: "61576.03", issRetido: false, retencoes: pct } });
    expect(xml).toContain("<vPis>400.24</vPis><vCofins>1847.28</vCofins><tpRetPisCofins>3</tpRetPisCofins></piscofins><vRetIRRF>923.64</vRetIRRF><vRetCSLL>2863.28</vRetCSLL>");
    expect(calcularNota({ valorServico: "61576.03", issRetido: false, pct }).valorLiquido).toBe(subtrair("61576.03", "923.64", "2863.28"));
    expect(validarXsd(xml).ok).toBe(true);
  });
  it("competência de 2027: sem PIS/COFINS próprios (a CBS substitui); sem percentuais, indTotTrib 0", () => {
    const { xml } = montarDps({ ...presumido, competencia: "2027-01-01", emitidaEm: new Date("2027-01-10T12:00:00Z"), prestador: { ...presumido.prestador, pTotTrib: null } });
    expect(xml).not.toContain("piscofins");
    expect(xml).not.toContain("tribFed");
    expect(xml).toContain("<totTrib><indTotTrib>0</indTotTrib></totTrib>");
    expect(xml).toContain("<IBSCBS>");
    expect(validarXsd(xml).ok).toBe(true);
  });
  it("Regime Normal sem os códigos do IBS/CBS não monta a DPS", () => {
    expect(() => montarDps({ ...presumido, ibscbs: null })).toThrow(ErroCadastroDps);
  });
  it("percentual de tributos fora da faixa é erro de cadastro", () => {
    expect(() => totalTributos({ ...presumido.prestador, pTotTrib: { fed: "120" } })).toThrow(ErroCadastroDps);
  });
  it("Simples continua igual: ME/EPP com pTotTribSN e sem PIS/COFINS próprios", () => {
    const { xml } = montarDps({ ...presumido, prestador: { cnpj: "11222333000181", codMunicipio: "4301602", opSimpNac: 3, regime: "ME", aliquotaSimples: "6.00" }, ibscbs: null });
    expect(xml).toContain("<pTotTribSN>6.00</pTotTribSN>");
    expect(xml).not.toContain("piscofins");
  });
});

describe("IBS/CBS por regime", () => {
  const entrada: EntradaIbsCbs = {
    opSimpNac: 1,
    regimeIbsCbsSn: 1,
    cAtvSnEmpresa: "08",
    servico: null,
    correlacao: [{ indOp: "100301", cClassTrib: "000001" }],
    cstDoCclasstrib: { "000001": "000" },
  };
  it("Regime Normal: grupo sempre ligado, mesmo com a chave do Simples desligada", () => {
    expect(modoIbsCbsDaEmpresa("desligado", 1)).toBe("grupo");
    expect(modoIbsCbsDaEmpresa(undefined, 1)).toBe("grupo");
    expect(modoIbsCbsDaEmpresa("desligado", 3)).toBe("desligado");
    expect(modoIbsCbsDaEmpresa("completo", 2)).toBe("completo");
  });
  it("Regime Normal nunca leva campos do Simples (regApIBSCBSSN, cAtvSN)", () => {
    expect(resolverIbsCbs("completo", entrada)).toEqual({ cIndOp: "100301", cst: "000", cClassTrib: "000001", regApIBSCBSSN: null, cAtvSN: null });
  });
});

describe("correlação oficial do IBS/CBS por competência", () => {
  const v1 = { indOp: "100301", cClassTrib: "000001", inicioVigencia: "2026-12-07" };
  const v2 = { indOp: "100301", cClassTrib: "200052", inicioVigencia: "2027-03-01" };
  it("competência 12/2026 usa a tabela de 07/12 (antes ficava vazia e a nota parava pedindo cClassTrib)", () => {
    expect(correlacaoVigente([v1], "2026-12-01")).toEqual([{ indOp: "100301", cClassTrib: "000001" }]);
  });
  it("competência anterior à primeira tabela usa a primeira", () => {
    expect(correlacaoVigente([v1, v2], "2026-10-01")).toEqual([{ indOp: "100301", cClassTrib: "000001" }]);
  });
  it("vale a versão mais nova até o fim do mês", () => {
    expect(correlacaoVigente([v1, v2], "2027-03-01")).toEqual([{ indOp: "100301", cClassTrib: "200052" }]);
    expect(correlacaoVigente([v1, v2], "2027-02-01")).toEqual([{ indOp: "100301", cClassTrib: "000001" }]);
  });
  it("sem linhas, vazio", () => {
    expect(correlacaoVigente([], "2026-12-01")).toEqual([]);
  });
});

describe("Regime Normal no leiaute 1.00 (volta quando a Sefin recusa 1.01 com E1235)", () => {
  it("sai sem IBS/CBS, com PIS/COFINS próprios e total aproximado, válida no XSD 1.00", () => {
    const { xml } = montarDps({ ...presumido, ibscbs: null, leiaute: "1.00" });
    expect(xml).toContain('versao="1.00"');
    expect(xml).not.toContain("IBSCBS");
    expect(xml).toContain("<CST>01</CST>");
    expect(xml).toContain("<tpRetPisCofins>2</tpRetPisCofins>");
    const v = validarXsd(xml, XSD_100);
    expect(v.saida).not.toMatch(/fails to validate/);
    expect(v.ok).toBe(true);
  });
});

describe("leiaute 1.02 (release 3 da NT 009, produção restrita desde 07/12/2026)", () => {
  it("produção restrita usa 1.02; produção segue no endereço atual", () => {
    expect(leiautePadrao("restrita")).toBe("1.02");
    expect(leiautePadrao("producao", new Date("2026-12-17T12:00:00Z"))).toBe("1.01");
  });
  it("DPS do Lucro Presumido com IBS/CBS sai com versao 1.02 e é válida no XSD 1.02", () => {
    const { xml } = montarDps({ ...presumido, leiaute: "1.02" });
    expect(xml).toContain('versao="1.02"');
    expect(xml).toContain("<IBSCBS>");
    const v = validarXsd(xml, XSD_102);
    expect(v.saida).not.toMatch(/fails to validate/);
    expect(v.ok).toBe(true);
  });
  it("cancelamento 1.02 aceita a chave nova (série + código alfanumérico) e é válido no XSD", () => {
    // NFS + cMun(7) + amb(1) + tpInsc(1) | CNPJ(14) | nNFSe(13) + AAMM(4) + série DPS(5) | código(4) | DV
    const nova = "430160221" + "11222333000181" + "0000000000007" + "2612" + "00900" + "AB3C" + "7";
    expect(nova).toHaveLength(50);
    const { xml } = montarPedidoCancelamento({ ambiente: "restrita", cnpjAutor: "11222333000181", chaveAcesso: nova, codigoMotivo: "1", motivo: "Erro na emissão da nota de teste", em: new Date("2026-12-17T12:00:00Z"), versao: "1.02" });
    expect(xml).toContain('versao="1.02"');
    const v = validarXsd(xml, XSD_EVT_102);
    expect(v.saida).not.toMatch(/fails to validate/);
    expect(v.ok).toBe(true);
  });
});

describe("produção: Regime Normal na 1.02, no endereço /v2", () => {
  const agora = new Date("2026-12-17T12:00:00Z");
  it("Presumido/Real vão na 1.02; Simples e MEI seguem no padrão; restrita sempre 1.02", () => {
    expect(leiauteDaEmpresa("producao", 1, agora)).toBe("1.02");
    expect(leiauteDaEmpresa("producao", 3, agora)).toBe("1.01");
    expect(leiauteDaEmpresa("producao", 2, agora)).toBe("1.01");
    expect(leiauteDaEmpresa("restrita", 3, agora)).toBe("1.02");
  });
  it("com NFSE_SIMPLES_V2=sim, Simples e MEI também vão na 1.02 na produção", () => {
    expect(leiauteDaEmpresa("producao", 3, agora, true)).toBe("1.02");
    expect(leiauteDaEmpresa("producao", 2, agora, true)).toBe("1.02");
    expect(leiauteDaEmpresa("producao", 1, agora, true)).toBe("1.02");
    expect(leiauteDaEmpresa("restrita", 3, agora, true)).toBe("1.02");
    expect(leiauteDaEmpresa("producao", 3, agora, false)).toBe("1.01");
  });
  it("só a 1.02 na produção troca de endereço", () => {
    const atual = "https://sefin.nfse.gov.br/SefinNacional";
    expect(urlSefinDoLeiaute(atual, "producao", "1.02")).toBe(SEFIN_V2_PRODUCAO);
    expect(urlSefinDoLeiaute(atual, "producao", "1.00")).toBe(atual);
    expect(urlSefinDoLeiaute(atual, "producao", "1.01")).toBe(atual);
    const restrita = "https://sefin.producaorestrita.nfse.gov.br/SefinNacional";
    expect(urlSefinDoLeiaute(restrita, "restrita", "1.02")).toBe(restrita);
  });
  it("lê a versão da DPS dentro da NFS-e guardada (para cancelar no endereço certo)", () => {
    expect(versaoDaDps('<NFSe><infNFSe><DPS xmlns="x" versao="1.02"><infDPS/></DPS></infNFSe></NFSe>')).toBe("1.02");
    expect(versaoDaDps('<NFSe versao="1.00"><infNFSe><DPS versao="1.00"/></infNFSe></NFSe>')).toBe("1.00");
    expect(versaoDaDps("<NFSe/>")).toBeNull();
  });
});
