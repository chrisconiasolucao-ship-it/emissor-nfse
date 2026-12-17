import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ErroCadastroDps, montarDps, type DadosDps } from "@/lib/nfse/dps-builder";
import {
  aliquotasDoAno,
  descricaoPadrao,
  ehLocacao,
  grupoImovel,
  parcelasDoForm,
  previaLocacao,
  problemasLocacao,
  valorServicoLocacao,
  type DadosLocacao,
} from "@/lib/locacao/locacao";

const XSD = resolve(__dirname, "../fixtures/xsd-v1.02/DPS_v1.02.xsd");
function validarXsd(xml: string): { ok: boolean; saida: string } {
  const dir = mkdtempSync(join(tmpdir(), "dps-loc-"));
  const arq = join(dir, "dps.xml");
  writeFileSync(arq, xml);
  try {
    return { ok: true, saida: execFileSync("xmllint", ["--noout", "--schema", XSD, arq], { stdio: "pipe" }).toString() };
  } catch (e) {
    return { ok: false, saida: (e as { stderr?: Buffer }).stderr?.toString() ?? String(e) };
  }
}

const imovel: DadosLocacao = {
  residencial: true,
  codMunicipio: "4301602",
  inscricaoImobiliaria: "01.02.033.0450.001",
  endereco: { cep: "96400000", logradouro: "RUA DAS FLORES", numero: "120", complemento: "AP 302", bairro: "CENTRO" },
  copropriedade: "100",
  valorTotal: "3000.00",
  vencimento: "2027-01-10",
  parcelas: [
    { tipo: "01", valor: "120.00" },
    { tipo: "03", valor: "380.00" },
    { tipo: "04", valor: "600.00" },
  ],
};

const aluguel: DadosDps = {
  ambiente: "restrita",
  leiaute: "1.02",
  emitidaEm: new Date("2026-12-17T12:15:00Z"),
  serie: "900",
  numero: 8,
  competencia: "2026-12-01",
  prestador: { cnpj: "11222333000181", codMunicipio: "4301602", opSimpNac: 1, regime: "LUCRO_PRESUMIDO", pTotTrib: null },
  tomador: { tipoDocumento: "CPF", documento: "529.982.247-25", nome: "INQUILINA DE TESTE" },
  servico: { codMunicipioPrestacao: "4301602", codigoTributacaoNacional: "990301", codigoNbs: "110021000", descricao: "Locação do imóvel Rua das Flores 120, referente a 12/2026." },
  valores: { valorServico: "3000.00", issRetido: false },
  ibscbs: { cIndOp: "020101", cst: "200", cClassTrib: "200027", regApIBSCBSSN: null, cAtvSN: null },
  locacao: imovel,
};

describe("nota de aluguel: regras", () => {
  it("reconhece os códigos 99.03", () => {
    expect(ehLocacao("990301")).toBe(true);
    expect(ehLocacao("990305")).toBe(true);
    expect(ehLocacao("990101")).toBe(false);
    expect(ehLocacao("171901")).toBe(false);
  });
  it("vServ = copropriedade × valor total (E0433)", () => {
    expect(valorServicoLocacao({ copropriedade: "100", valorTotal: "3000" })).toBe("3000.00");
    expect(valorServicoLocacao({ copropriedade: "50", valorTotal: "3000" })).toBe("1500.00");
    expect(valorServicoLocacao({ copropriedade: "33.33", valorTotal: "1000" })).toBe("333.30");
  });
  it("aponta CIB/endereço, redutor social fora do residencial, outras sem descrição e parcelas maiores que o total", () => {
    expect(problemasLocacao(imovel)).toEqual([]);
    expect(problemasLocacao({ ...imovel, endereco: null }).join()).toMatch(/CIB/);
    expect(problemasLocacao({ ...imovel, endereco: null, cib: "AB12CD34" })).toEqual([]);
    expect(problemasLocacao({ ...imovel, residencial: false }).join()).toMatch(/Redutor social/);
    expect(problemasLocacao({ ...imovel, parcelas: [{ tipo: "99", valor: "10" }] }).join()).toMatch(/Descreva/);
    expect(problemasLocacao({ ...imovel, parcelas: [{ tipo: "01", valor: "5000" }] }).join()).toMatch(/maior que o valor total/);
    expect(problemasLocacao({ ...imovel, copropriedade: "0" }).join()).toMatch(/Copropriedade/);
  });
  it("parcelas do formulário: só as com valor", () => {
    expect(parcelasDoForm({ iptu: "120", condominio: null, redutorSocial: "600", outrasValor: "0" })).toEqual([
      { tipo: "01", valor: "120.00" },
      { tipo: "04", valor: "600.00" },
    ]);
  });
  it("descrição padrão da nota", () => {
    expect(descricaoPadrao("990301", "Ap 302 Rua das Flores", "2027-01")).toBe("Locação do imóvel Ap 302 Rua das Flores, referente a 01/2027.");
  });
});

describe("nota de aluguel: prévia da base e do IBS/CBS", () => {
  it("alíquotas: 2026 teste (CBS 0,9 / IBS 0,1); 2027 e 2028 CBS 10,40 + IBS 0,05 estadual + 0,05 municipal", () => {
    expect(aliquotasDoAno("2026-12-01")).toEqual({ cbs: "0.90", ibsUf: "0.10", ibsMun: "0.00", teste: true });
    expect(aliquotasDoAno("2027-01-01")).toEqual({ cbs: "10.40", ibsUf: "0.05", ibsMun: "0.05", teste: false });
    expect(aliquotasDoAno("2029-01-01")).toBeNull();
  });
  it("2027, residencial R$ 3.000 com IPTU 120, condomínio 380 e redutor 600: base 1.900, CBS 3,12% e IBS 0,03%", () => {
    const p = previaLocacao(imovel, "2027-01-01");
    expect(p.valorServico).toBe("3000.00");
    expect(p.parcelas).toBe("1100.00");
    expect(p.base).toBe("1900.00");
    expect(p.aliquotas?.cbsEfetiva).toBe("3.1200");
    expect(p.aliquotas?.ibsUfEfetiva).toBe("0.0150");
    expect(p.cbs).toBe("59.28");
    expect(p.ibs).toBe("0.57");
  });
  it("copropriedade de 50%: parcelas e valor pela metade", () => {
    const p = previaLocacao({ ...imovel, copropriedade: "50" }, "2027-01-01");
    expect(p.valorServico).toBe("1500.00");
    expect(p.parcelas).toBe("550.00");
    expect(p.base).toBe("950.00");
  });
  it("2026 no Lucro Presumido: PIS/COFINS da nota também saem da base", () => {
    const p = previaLocacao(imovel, "2026-12-01", { pis: "0.65", cofins: "3.00" });
    expect(p.pisCofins).toBe("109.50");
    expect(p.base).toBe("1790.50");
  });
});

describe("nota de aluguel: XML da DPS 1.02", () => {
  it("grupo do imóvel com endereço, inscrição e as parcelas fora da base", () => {
    expect(grupoImovel(imovel)).toBe(
      "<imovel><cMun>4301602</cMun><gLocacao><pCopropriedade>100.00</pCopropriedade><vTotOper>3000.00</vTotOper><dVencOrig>2027-01-10</dVencOrig></gLocacao>" +
        "<gUnidImob><inscImobFisc>01.02.033.0450.001</inscImobFisc><end><CEP>96400000</CEP><xLgr>RUA DAS FLORES</xLgr><nro>120</nro><xCpl>AP 302</xCpl><xBairro>CENTRO</xBairro></end>" +
        "<gAjusteBCLocImoveis><tpAjusteBCLocImoveis>01</tpAjusteBCLocImoveis><vAjusteBCLocImoveis>120.00</vAjusteBCLocImoveis></gAjusteBCLocImoveis>" +
        "<gAjusteBCLocImoveis><tpAjusteBCLocImoveis>03</tpAjusteBCLocImoveis><vAjusteBCLocImoveis>380.00</vAjusteBCLocImoveis></gAjusteBCLocImoveis>" +
        "<gAjusteBCLocImoveis><tpAjusteBCLocImoveis>04</tpAjusteBCLocImoveis><vAjusteBCLocImoveis>600.00</vAjusteBCLocImoveis></gAjusteBCLocImoveis></gUnidImob></imovel>",
    );
  });
  it("Lucro Presumido: sem ISS (tribISSQN 4), redução de 70% (200027), imóvel no IBSCBS, válida no XSD", () => {
    const { xml } = montarDps(aluguel);
    expect(xml).toContain("<cTribNac>990301</cTribNac><cNBS>110021000</cNBS>");
    expect(xml).toContain("<tribMun><tribISSQN>4</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>");
    expect(xml).not.toContain("pAliq>");
    expect(xml).toContain("<vServPrest><vServ>3000.00</vServ></vServPrest>");
    expect(xml).toContain("<IBSCBS><cIndOp>020101</cIndOp><imovel><cMun>4301602</cMun>");
    expect(xml).toContain("<valores><trib><CST>200</CST><cClassTrib>200027</cClassTrib></trib></valores></IBSCBS>");
    const v = validarXsd(xml);
    expect(v.saida).not.toMatch(/fails to validate/);
    expect(v.ok).toBe(true);
  });
  it("com CIB, copropriedade 50% e desconto: vServ e descontos proporcionais, outras parcelas com descrição, válida no XSD", () => {
    const { xml } = montarDps({
      ...aluguel,
      servico: { ...aluguel.servico, codigoNbs: "110022000" },
      locacao: {
        ...imovel,
        residencial: false,
        cib: "ab12cd34",
        endereco: null,
        inscricaoImobiliaria: null,
        copropriedade: "50",
        descontoIncondicionado: "200",
        parcelas: [{ tipo: "99", valor: "50", descricao: "Seguro incêndio" }],
      },
    });
    expect(xml).toContain("<vServPrest><vServ>1500.00</vServ></vServPrest><vDescCondIncond><vDescIncond>100.00</vDescIncond></vDescCondIncond>");
    expect(xml).toContain("<pCopropriedade>50.00</pCopropriedade><vTotOper>3000.00</vTotOper><vDescIncondTot>200.00</vDescIncondTot>");
    expect(xml).toContain("<gUnidImob><cCIB>AB12CD34</cCIB><gAjusteBCLocImoveis><tpAjusteBCLocImoveis>99</tpAjusteBCLocImoveis><xTpAjusteBCLocImoveis>Seguro incêndio</xTpAjusteBCLocImoveis>");
    expect(validarXsd(xml).ok).toBe(true);
  });
  it("Simples (ME) com o grupo IBSCBS: também válida no XSD", () => {
    const { xml } = montarDps({ ...aluguel, prestador: { cnpj: "11222333000181", codMunicipio: "4301602", opSimpNac: 3, regime: "ME", aliquotaSimples: "6" } });
    expect(xml).toContain("<tribISSQN>4</tribISSQN>");
    expect(validarXsd(xml).ok).toBe(true);
  });
  it("erros de cadastro: sem imóvel, NBS errada, ISS retido, leiaute antigo", () => {
    expect(() => montarDps({ ...aluguel, locacao: null })).toThrow(ErroCadastroDps);
    expect(() => montarDps({ ...aluguel, servico: { ...aluguel.servico, codigoNbs: "113011000" } })).toThrow(/NBS/);
    expect(() => montarDps({ ...aluguel, servico: { ...aluguel.servico, codigoNbs: "110022000" } })).toThrow(/tipo do imóvel/);
    expect(() => montarDps({ ...aluguel, valores: { valorServico: "3000", issRetido: true, aliquotaIss: "2" } })).toThrow(/ISS/);
    expect(() => montarDps({ ...aluguel, leiaute: "1.00" })).toThrow(ErroCadastroDps);
    expect(() => montarDps({ ...aluguel, locacao: { ...imovel, endereco: null } })).toThrow(/CIB/);
  });
  it("imóvel em nota que não é de aluguel é erro", () => {
    expect(() => montarDps({ ...aluguel, servico: { ...aluguel.servico, codigoTributacaoNacional: "171901", codigoNbs: "113011000" } })).toThrow(/99.03/);
  });
});
