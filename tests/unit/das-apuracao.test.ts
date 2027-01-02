import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { lerExtratoPgdas } from "@/lib/das/extrato-pgdas";
import { anexoDoCAtv, dozeMeses, janelaDoRbt12, montarApuracao, receitaParaGuardar, receitasDasNotas } from "@/lib/das/apuracao";

describe("apuração do DAS pelas notas", () => {
  it("cAtvSN vira anexo", () => {
    expect(anexoDoCAtv("07")).toBe("III");
    expect(anexoDoCAtv("09")).toBe("V_fator_r");
    expect(anexoDoCAtv("14")).toBe("IV");
    expect(anexoDoCAtv("90")).toBe("fora");
    expect(anexoDoCAtv(null)).toBeNull();
  });

  it("folha do mês não mexe na receita do extrato ou digitada; sem ela, vale a soma das notas", () => {
    const m = (receita: string, origem: string) => ({ competencia: "2026-11-01", receita, folha: null, origem });
    expect(receitaParaGuardar(m("5000", "pgdas"), "1000.00")).toEqual({ receita: "5000.00", origem: "pgdas" });
    expect(receitaParaGuardar(m("0", "manual"), "1000.00")).toEqual({ receita: "0.00", origem: "manual" });
    expect(receitaParaGuardar(m("900", "notas"), "1000.00")).toEqual({ receita: "1000.00", origem: "notas" });
    expect(receitaParaGuardar(null, "1000.00")).toEqual({ receita: "1000.00", origem: "notas" });
  });

  it("12 meses anteriores, do mais antigo ao mais novo", () => {
    const m = dozeMeses("2026-11-01");
    expect(m[0]).toBe("2025-11-01");
    expect(m[11]).toBe("2026-10-01");
  });

  it("agrupa por anexo e ISS retido; serviço manda sobre a empresa", () => {
    const { receitas, avisos } = receitasDasNotas([
      { valor_servico: 1000, iss_retido: false, cativ_sn: null },
      { valor_servico: "500.50", iss_retido: true, cativ_sn: null },
      { valor_servico: 200, iss_retido: false, cativ_sn: "14" },
      { valor_servico: 99, iss_retido: false, cativ_sn: "90" },
    ], "07", false);
    expect(receitas.map((r) => [r.anexo, r.issRetido, r.valor])).toEqual([["III", false, "1000.00"], ["III", true, "500.50"], ["IV", false, "200.00"]]);
    expect(avisos).toEqual([]);
  });

  it("RBT12 dos 12 meses e aviso de mês vazio", () => {
    const historico = dozeMeses("2026-11-01").slice(1).map((c) => ({ competencia: c, receita: 25000, folha: null }));
    const a = montarApuracao({ competencia: "2026-11-01", notas: [{ valor_servico: 25000, iss_retido: false, cativ_sn: "07" }], historico, cativEmpresa: null, issFixo: false, inicioAtividade: null });
    expect(a.rbt12).toBe("275000.00");
    expect(a.mesesSemDado).toEqual(["2025-11-01"]);
    expect(a.incompleto).toBe(true);
    expect(a.avisos.some((x) => /Faltam 1 mês/.test(x))).toBe(true);
  });

  it("início de atividade há 2 meses: RBT12 proporcional", () => {
    const historico = [{ competencia: "2026-09-01", receita: 4000, folha: 1000 }, { competencia: "2026-10-01", receita: 6000, folha: 1000 }];
    const a = montarApuracao({ competencia: "2026-11-01", notas: [{ valor_servico: 9000, iss_retido: false, cativ_sn: "09" }], historico, cativEmpresa: null, issFixo: false, inicioAtividade: "2026-09-15" });
    expect(a.rbt12Origem).toBe("proporcional");
    expect(a.rbt12).toBe("60000.00");
    expect(a.fatorR).toBe("20.00");
    expect(a.parcelas[0]!.anexo).toBe("V");
  });
});

describe("regressão do FluxoDAS: extrato de 09/2026 (Anexo III, matriz e filial)", () => {
  it("histórico do extrato + notas dos dois estabelecimentos = DAS de R$ 5.176,29", () => {
    const e = lerExtratoPgdas(readFileSync(resolve(__dirname, "../fixtures/pgdas/extrato-anexo-iii.txt"), "utf8"));
    const nota = (estabelecimento: string, valor: string) => ({ valor_servico: valor, iss_retido: false, cativ_sn: "07", estabelecimento, municipioEstabelecimento: "4302709", municipioIncidencia: "4302709" });
    const a = montarApuracao({
      competencia: e.periodo,
      notas: [nota("11222333000103", "23799.00"), nota("11222333000294", "27699.00")],
      historico: e.receitas.map((r) => ({ competencia: r.competencia, receita: r.receita, folha: null })),
      cativEmpresa: null, issFixo: false, inicioAtividade: null,
    });
    expect(a.incompleto).toBe(false);
    expect(a.rbt12).toBe("511513.09");
    expect(a.parcelas.map((p) => p.valor)).toEqual(["2392.14", "2784.15"]);
    expect(a.total).toBe("5176.29");
  });

  it("separa ISS retido (15), outro município (13) e próprio (14)", () => {
    const { receitas, avisos } = receitasDasNotas([
      { valor_servico: 100, iss_retido: true, cativ_sn: "07", estabelecimento: "A", municipioEstabelecimento: "1", municipioIncidencia: "1" },
      { valor_servico: 100, iss_retido: false, cativ_sn: "07", estabelecimento: "A", municipioEstabelecimento: "1", municipioIncidencia: "2" },
      { valor_servico: 100, iss_retido: false, cativ_sn: "07", estabelecimento: "A", municipioEstabelecimento: "1", municipioIncidencia: "1" },
    ], null, false);
    expect(receitas.map((r) => r.descricao)).toEqual(["Anexo III · ISS para outro município (13)", "Anexo III · ISS do próprio município (14)", "Anexo III · ISS retido (15)"]);
    expect(avisos.some((x) => /outro município/.test(x))).toBe(true);
  });
});

describe("janela do RBT12 na virada (LC 214/2025 e Resolução CGSN 200/2026)", () => {
  it("dez/2026, jan e fev/2027 seguem os 12 meses anteriores; a partir de mar/2027, 12 meses antes do mês anterior", () => {
    expect(janelaDoRbt12("2026-12-01")).toEqual(dozeMeses("2026-12-01")); // dez/2025 a nov/2026
    expect(janelaDoRbt12("2027-01-01")[0]).toBe("2026-01-01");
    expect(janelaDoRbt12("2027-01-01").at(-1)).toBe("2026-12-01");
    expect(janelaDoRbt12("2027-02-01").at(-1)).toBe("2027-01-01"); // fev/2026 a jan/2027
    expect(janelaDoRbt12("2027-03-01")[0]).toBe("2026-02-01"); // fev/2026 a jan/2027 (mesma de fevereiro)
    expect(janelaDoRbt12("2027-03-01").at(-1)).toBe("2027-01-01");
    expect(janelaDoRbt12("2027-05-01")[0]).toBe("2026-04-01"); // abr/2026 a mar/2027
    expect(janelaDoRbt12("2027-05-01").at(-1)).toBe("2027-03-01");
  });

  it("a apuração de março/2027 não usa a receita de fevereiro no RBT12", () => {
    const hist = [...janelaDoRbt12("2027-03-01"), "2027-02-01"].map((competencia) => ({ competencia, receita: competencia === "2027-02-01" ? "999999.00" : "10000.00", folha: null }));
    const a = montarApuracao({ competencia: "2027-03-01", notas: [], historico: hist, cativEmpresa: "07", issFixo: false, inicioAtividade: null });
    expect(a.rbt12).toBe("120000.00");
  });
});
