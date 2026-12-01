import { describe, expect, it } from "vitest";
import { anexoDoCAtv, dozeMeses, montarApuracao, receitasDasNotas } from "@/lib/das/apuracao";

describe("apuração do DAS pelas notas", () => {
  it("cAtvSN vira anexo", () => {
    expect(anexoDoCAtv("07")).toBe("III");
    expect(anexoDoCAtv("09")).toBe("V_fator_r");
    expect(anexoDoCAtv("14")).toBe("IV");
    expect(anexoDoCAtv("90")).toBe("fora");
    expect(anexoDoCAtv(null)).toBeNull();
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
    expect(a.avisos.some((x) => /sem receita/.test(x))).toBe(true);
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
