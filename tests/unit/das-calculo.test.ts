import { describe, expect, it } from "vitest";
import { aliquotaEfetiva, apurar, faixaDe, rbt12Proporcional } from "@/lib/das/calculo";
import { TABELAS } from "@/lib/das/tabelas";
import Decimal from "decimal.js";

describe("tabelas do Simples (LC 155/2016)", () => {
  it("a repartição de cada faixa soma 100%", () => {
    for (const [anexo, faixas] of Object.entries(TABELAS)) {
      faixas.forEach((f, i) => {
        const soma = Object.values(f.reparticao).reduce((a, p) => a.plus(p!), new Decimal(0));
        expect(soma.toFixed(2), `Anexo ${anexo} faixa ${i + 1}`).toBe("100.00");
      });
    }
  });
});

describe("cálculo do DAS", () => {
  it("acha a faixa pelo RBT12 (limite fecha a faixa)", () => {
    expect(faixaDe("III", new Decimal(180000)).numero).toBe(1);
    expect(faixaDe("III", new Decimal("180000.01")).numero).toBe(2);
    expect(faixaDe("III", new Decimal(4800000)).numero).toBe(6);
  });

  it("alíquota efetiva = (RBT12 × nominal − dedução) ÷ RBT12", () => {
    expect(aliquotaEfetiva("III", "300000.00").mul(100).toFixed(4)).toBe("8.0800");
    expect(aliquotaEfetiva("III", "0").mul(100).toFixed(4)).toBe("6.0000");
    expect(aliquotaEfetiva("I", "100000").mul(100).toFixed(4)).toBe("4.0000");
  });

  it("Anexo III, 2ª faixa: valor e repartição por tributo", () => {
    const r = apurar({ rbt12: "300000.00", receitas: [{ anexo: "III", valor: "25000.00" }] });
    const p = r.parcelas[0]!;
    expect(p.faixa).toBe(2);
    expect(p.aliquotaEfetiva).toBe("8.0800");
    expect(Object.fromEntries(p.tributos.map((t) => [t.tributo, t.valor]))).toEqual({
      IRPJ: "80.80", CSLL: "70.70", COFINS: "283.81", PIS: "61.61", CPP: "876.68", ISS: "646.40",
    });
    expect(r.total).toBe("2020.00");
  });

  it("ISS retido pelo tomador sai do DAS", () => {
    const r = apurar({ rbt12: "300000.00", receitas: [{ anexo: "III", valor: "25000.00", issRetido: true }] });
    expect(r.total).toBe("1373.60");
    expect(r.parcelas[0]!.foraDoDas).toEqual([{ tributo: "ISS", percentual: "2.5856", valor: "646.40" }]);
  });

  it("5ª faixa: ISS limitado a 5% e a sobra vai para os federais", () => {
    const r = apurar({ rbt12: "3000000.00", receitas: [{ anexo: "III", valor: "100000.00" }] });
    const p = r.parcelas[0]!;
    expect(p.aliquotaEfetiva).toBe("16.8120");
    expect(p.tributos.find((t) => t.tributo === "ISS")!.percentual).toBe("5.0000");
    // soma dos tributos arredondados um a um (1 centavo abaixo de 100.000 × 16,812%); conferir com PGDAS-D real
    expect(r.total).toBe("16811.99");
  });

  it("fator R escolhe entre Anexo III e V", () => {
    const alto = apurar({ rbt12: "300000.00", folha12: "100000.00", receitas: [{ anexo: "V_fator_r", valor: "10000.00" }] });
    expect(alto.fatorR).toBe("33.33");
    expect(alto.parcelas[0]!.anexo).toBe("III");
    const baixo = apurar({ rbt12: "300000.00", folha12: "50000.00", receitas: [{ anexo: "V_fator_r", valor: "10000.00" }] });
    expect(baixo.parcelas[0]!.anexo).toBe("V");
    const sem = apurar({ rbt12: "300000.00", receitas: [{ anexo: "V_fator_r", valor: "10000.00" }] });
    expect(sem.parcelas[0]!.anexo).toBe("V");
    expect(sem.avisos.length).toBe(1);
  });

  it("acima do sublimite ISS fica fora do DAS", () => {
    const r = apurar({ rbt12: "4000000.00", receitas: [{ anexo: "III", valor: "300000.00" }] });
    expect(r.parcelas[0]!.tributos.some((t) => t.tributo === "ISS")).toBe(false);
    expect(r.avisos[0]).toMatch(/sublimite/);
  });

  it("RBT12 de início de atividade", () => {
    expect(rbt12Proporcional([], "5000.00")).toBe("60000.00");
    expect(rbt12Proporcional(["4000.00", "6000.00"], "9000.00")).toBe("60000.00");
  });
});

/** Extratos reais do PGDAS-D enviados pelo José (PA 09/2026): o cálculo bate centavo a centavo. */
describe("conferência com PGDAS-D real", () => {
  const porTributo = (r: ReturnType<typeof apurar>) => {
    const t: Record<string, string> = {};
    for (const p of r.parcelas) for (const x of p.tributos) t[x.tributo] = new Decimal(t[x.tributo] ?? 0).plus(x.valor).toFixed(2);
    return t;
  };

  it("Anexo III, RBT12 511.513,09 (dois estabelecimentos)", () => {
    const a = apurar({ rbt12: "511513.09", receitas: [{ anexo: "III", valor: "23799.00" }] });
    expect(porTributo(a)).toEqual({ IRPJ: "95.69", CSLL: "83.72", COFINS: "326.29", PIS: "70.81", CPP: "1038.19", ISS: "777.44" });
    expect(a.total).toBe("2392.14");
    expect(apurar({ rbt12: "511513.09", receitas: [{ anexo: "III", valor: "27699.00" }] }).total).toBe("2784.15");
  });

  it("Anexo I, 5ª faixa, com substituição tributária e monofásicos", () => {
    const a = apurar({ rbt12: "3115087.04", receitas: [
      { anexo: "I", valor: "122972.15" },
      { anexo: "I", valor: "12825.50", semTributos: ["ICMS"] },
      { anexo: "I", valor: "47450.00", semTributos: ["COFINS", "PIS"] },
      { anexo: "I", valor: "17771.00", semTributos: ["ICMS", "COFINS", "PIS"] },
    ] });
    expect(porTributo(a)).toEqual({ IRPJ: "1271.17", CSLL: "808.92", COFINS: "1989.14", PIS: "430.93", CPP: "9707.10", ICMS: "6564.10" });
    expect(a.total).toBe("20771.36");
  });
});
