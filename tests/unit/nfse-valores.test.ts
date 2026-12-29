import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lerEventoNfse, lerValoresNfse } from "@/lib/nfse/nfse-valores";

const base = readFileSync("tests/fixtures/nfse-170.xml", "utf8");

/** NFS-e com ISS apurado, ISS retido pelo tomador, IRRF, CSLL e PIS/COFINS retidos (tpRetPisCofins 3) e substituição. */
const comTributos = base
  .replace("<valores><vLiq>1350.00</vLiq></valores>", "<valores><vBC>1350.00</vBC><pAliqAplic>2.00</pAliqAplic><vISSQN>27.00</vISSQN><vTotalRet>91.13</vTotalRet><vLiq>1258.87</vLiq></valores>")
  .replace("<tpRetISSQN>1</tpRetISSQN>", "<tpRetISSQN>2</tpRetISSQN><pAliq>2.00</pAliq>")
  .replace("<totTrib>", "<tribFed><piscofins><CST>01</CST><vBCPisCofins>1350.00</vBCPisCofins><pAliqPis>0.65</pAliqPis><pAliqCofins>3.00</pAliqCofins><vPis>8.78</vPis><vCofins>40.50</vCofins><tpRetPisCofins>3</tpRetPisCofins></piscofins><vRetIRRF>20.25</vRetIRRF><vRetCSLL>13.50</vRetCSLL></tribFed><totTrib>")
  .replace("<dCompet>2026-11-10</dCompet>", "<dCompet>2026-11-10</dCompet><subst><chSubstda>43016022112223330001810000000000000169260000000009</chSubstda><cMotivo>99</cMotivo></subst>");

describe("lerValoresNfse", () => {
  it("nota sem retenção: ISS não retido, sem retenções federais", () => {
    const v = lerValoresNfse(base);
    expect(v.chave_acesso).toBe("43016022112223330001810000000000000170260000000001");
    expect(v.valor_servico).toBe("1350.00");
    expect(v.iss_retido).toBe(false);
    expect(v.ret_irrf).toBeNull();
    expect(v.ret_pis).toBeNull();
    expect(v.valor_liquido).toBe("1350.00");
    expect(v.chave_substituida).toBeNull();
  });

  it("nota com ISS retido e retenções federais", () => {
    const v = lerValoresNfse(comTributos);
    expect(v.valor_iss).toBe("27.00");
    expect(v.aliquota).toBe("2.00");
    expect(v.iss_retido).toBe(true);
    expect(v.ret_irrf).toBe("20.25");
    expect(v.ret_csll).toBe("13.50");
    expect(v.ret_pis).toBe("8.78");
    expect(v.ret_cofins).toBe("40.50");
    expect(v.ret_inss).toBeNull();
    expect(v.total_retido).toBe("91.13");
    expect(v.chave_substituida).toBe("43016022112223330001810000000000000169260000000009");
  });

  it("PIS/COFINS não retidos (tpRetPisCofins 0) não contam como retenção", () => {
    const v = lerValoresNfse(comTributos.replace("<tpRetPisCofins>3</tpRetPisCofins>", "<tpRetPisCofins>0</tpRetPisCofins>"));
    expect(v.ret_pis).toBeNull();
    expect(v.ret_cofins).toBeNull();
    expect(v.ret_csll).toBe("13.50");
  });

  it("vRetCSLL com a soma (NT 007): reparte sem contar o PIS/COFINS duas vezes", () => {
    const soma = comTributos.replace("<vRetCSLL>13.50</vRetCSLL>", "<vRetCSLL>62.78</vRetCSLL>");
    const v = lerValoresNfse(soma);
    expect([v.ret_pis, v.ret_cofins, v.ret_csll]).toEqual(["8.78", "40.50", "13.50"]);
    // Lucro Real: vPis/vCofins próprios (1,65%/7,6%) não são o retido
    const real = lerValoresNfse(soma.replace("<vPis>8.78</vPis><vCofins>40.50</vCofins>", "<vPis>22.28</vPis><vCofins>102.60</vCofins>"));
    expect([real.ret_pis, real.ret_cofins, real.ret_csll]).toEqual(["8.78", "40.50", "13.50"]);
    const soPis = lerValoresNfse(soma.replace("<tpRetPisCofins>3<", "<tpRetPisCofins>5<").replace("62.78", "8.78"));
    expect([soPis.ret_pis, soPis.ret_cofins, soPis.ret_csll]).toEqual(["8.78", null, null]);
  });

  it("recusa XML que não é NFS-e", () => {
    expect(() => lerValoresNfse("<evento/>")).toThrow();
  });
});

const evento = (tag: string, extra = "") => `<?xml version="1.0" encoding="UTF-8"?>
<evento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.00">
  <infEvento Id="EVT430160221122233300018100000000000001702600000000011011010001">
    <verAplic>SefinNac</verAplic><ambGer>2</ambGer><nSeqEvento>1</nSeqEvento>
    <dhProc>2026-11-12T10:00:00-03:00</dhProc><nDFe>55</nDFe>
    <pedRegEvento versao="1.00">
      <infPedReg Id="PRE43016022112223330001810000000000000170260000000001${tag.slice(1)}001">
        <tpAmb>2</tpAmb><verAplic>x</verAplic><dhEvento>2026-11-12T09:59:00-03:00</dhEvento>
        <CNPJAutor>11222333000181</CNPJAutor>
        <chNFSe>43016022112223330001810000000000000170260000000001</chNFSe>
        <nPedRegEvento>001</nPedRegEvento>
        <${tag}><xDesc>Cancelamento</xDesc><cMotivo>1</cMotivo><xMotivo>Erro na emissão da nota</xMotivo>${extra}</${tag}>
      </infPedReg>
    </pedRegEvento>
  </infEvento>
</evento>`;

describe("lerEventoNfse", () => {
  it("cancelamento (e101101)", () => {
    const e = lerEventoNfse(evento("e101101"));
    expect(e).toEqual({ chave_nfse: "43016022112223330001810000000000000170260000000001", codigo: "101101", efeito: "cancelada", chave_substituta: null, ocorrido_em: "2026-11-12T10:00:00-03:00" });
  });

  it("cancelamento por substituição (e105102) traz a substituta", () => {
    const e = lerEventoNfse(evento("e105102", "<chSubstituta>43016022112223330001810000000000000171260000000002</chSubstituta>"));
    expect(e?.efeito).toBe("substituida");
    expect(e?.chave_substituta).toBe("43016022112223330001810000000000000171260000000002");
  });

  it("cancelamento de ofício conta como cancelada; outros eventos não mudam a nota", () => {
    expect(lerEventoNfse(evento("e305101"))?.efeito).toBe("cancelada");
    expect(lerEventoNfse(evento("e202201"))?.efeito).toBe("nenhum");
  });

  it("XML de NFS-e não é evento", () => {
    expect(lerEventoNfse(base)).toBeNull();
    expect(lerEventoNfse("lixo <<")).toBeNull();
  });
});

describe("IBS/CBS da NFS-e (Regime Normal, 17/12/2026)", () => {
  it("lê vCBS e vIBSTot do grupo IBSCBS; sem o grupo, null", async () => {
    const { lerValoresNfse } = await import("@/lib/nfse/nfse-valores");
    const xml = readFileSync("tests/fixtures/nfse-171-portal.xml", "utf8");
    expect(lerValoresNfse(xml)).toMatchObject({ valor_cbs: null, valor_ibs: null });
    const comIbs = xml.replace(/<DPS /, "<IBSCBS><totCIBS><gIBS><vIBSTot>1.00</vIBSTot></gIBS><gCBS><vCBS>9.00</vCBS></gCBS></totCIBS></IBSCBS><DPS ");
    expect(lerValoresNfse(comIbs)).toMatchObject({ valor_cbs: "9.00", valor_ibs: "1.00" });
  });
});
