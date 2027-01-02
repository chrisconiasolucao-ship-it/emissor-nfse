import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { aliquotaParaNotas, dozeMeses, janelaDoRbt12 } from "@/lib/das/apuracao";
import { aliquotaEfetiva } from "@/lib/das/calculo";
import { TABELAS, TABELAS_2027, tabelasDe } from "@/lib/das/tabelas";

describe("tabelas de 2027 (LC 214/2025)", () => {
  it("a repartição de cada faixa soma 100%", () => {
    for (const [anexo, faixas] of Object.entries(TABELAS_2027)) {
      faixas.forEach((f, i) => {
        const soma = Object.values(f.reparticao).reduce((a, p) => a.plus(p!), new Decimal(0));
        expect(soma.toFixed(2), `Anexo ${anexo} faixa ${i + 1}`).toBe("100.00");
      });
    }
  });

  it("faixas 1 a 5: CBS + IBS = PIS + COFINS de 2026, e a alíquota efetiva não muda", () => {
    for (const anexo of ["I", "II", "III", "IV", "V"] as const) {
      for (let i = 0; i < 5; i++) {
        const v = TABELAS[anexo][i]!.reparticao;
        const n = TABELAS_2027[anexo][i]!.reparticao;
        expect(new Decimal(n.CBS!).plus(n.IBS!).toFixed(2), `${anexo} ${i + 1}`).toBe(new Decimal(v.PIS!).plus(v.COFINS!).toFixed(2));
        expect(TABELAS_2027[anexo][i]!.nominal).toBe(TABELAS[anexo][i]!.nominal);
        expect(TABELAS_2027[anexo][i]!.deduzir).toBe(TABELAS[anexo][i]!.deduzir);
      }
    }
    expect(aliquotaEfetiva("III", "511513.09", TABELAS_2027).toFixed(10)).toBe(aliquotaEfetiva("III", "511513.09", TABELAS).toFixed(10));
  });

  it("a tabela vem pelo mês", () => {
    expect(tabelasDe("2026-12-01")).toBe(TABELAS);
    // Resolução CGSN 200/2026: janeiro e fevereiro/2027 seguem as tabelas de 2026
    expect(tabelasDe("2027-01-01")).toBe(TABELAS);
    expect(tabelasDe("2027-02-01")).toBe(TABELAS);
    expect(tabelasDe("2027-03-01")).toBe(TABELAS_2027);
  });
});

describe("alíquota para as notas de dois meses depois", () => {
  // 11 meses de dez/2025 a out/2026 com 40.000 cada; novembro vem das notas
  const historico = dozeMeses("2026-11-01").slice(1).map((competencia) => ({ competencia, receita: "40000.00", folha: "12000.00" }));

  it("apurando novembro/2026: RBT12 de dez/2025 a nov/2026, alíquota das notas de janeiro/2027", () => {
    const a = aliquotaParaNotas({ competencia: "2026-11-01", historico, receitaDoMes: "50000.00", inicioAtividade: null, anexos: ["III"] });
    expect(a.competenciaRbt12).toBe("2026-12-01");
    expect(a.competenciaNotas).toBe("2027-01-01");
    expect(a.receitaBaseOrigem).toBe("notas");
    expect(a.rbt12).toBe("490000.00"); // 11 × 40.000 + 50.000
    expect(a.incompleto).toBe(false);
    const iii = a.aliquotas[0]!;
    expect(iii.faixa).toBe(3);
    // (490.000 × 13,5% − 17.640) ÷ 490.000 = 9,9000%
    expect(iii.efetiva).toBe("9.9000");
    expect(iii.naNota).toBe("9.90");
    // notas de janeiro/2027: tabela de 2026 (Resolução CGSN 200/2026), ainda com PIS/COFINS e sem CBS
    expect(iii.tributos.some((t) => t.tributo === "PIS")).toBe(true);
    expect(iii.tributos.some((t) => t.tributo === "CBS")).toBe(false);
    const soma = iii.tributos.reduce((x, t) => x.plus(t.percentual), new Decimal(0));
    expect(soma.toFixed(2)).toBe("9.90");
  });

  it("apurando janeiro/2027: RBT12 de fev/2026 a jan/2027, a própria janela do PA 03/2027, com CBS nas notas de março", () => {
    const hist = dozeMeses("2027-01-01").slice(1).map((competencia) => ({ competencia, receita: "40000.00", folha: "12000.00" }));
    const a = aliquotaParaNotas({ competencia: "2027-01-01", historico: hist, receitaDoMes: "50000.00", inicioAtividade: null, anexos: ["III"] });
    expect(a.competenciaNotas).toBe("2027-03-01");
    expect(janelaDoRbt12("2027-03-01")).toEqual(dozeMeses("2027-02-01"));
    expect(janelaDoRbt12("2027-03-01").at(-1)).toBe("2027-01-01");
    expect(a.rbt12).toBe("490000.00");
    const iii = a.aliquotas[0]!;
    expect(iii.efetiva).toBe("9.9000");
    expect(iii.tributos.find((t) => t.tributo === "CBS")!.percentual).toBe("1.6246"); // 9,9% × 16,41%
    expect(iii.tributos.some((t) => t.tributo === "PIS")).toBe(false);
  });

  it("o mês apurado do extrato (histórico) manda sobre as notas", () => {
    const comNov = [...historico, { competencia: "2026-11-01", receita: "60000.00", folha: "12000.00" }];
    const a = aliquotaParaNotas({ competencia: "2026-11-01", historico: comNov, receitaDoMes: "50000.00", inicioAtividade: null, anexos: ["III"] });
    expect(a.receitaBaseOrigem).toBe("historico");
    expect(a.rbt12).toBe("500000.00");
  });

  it("fator R: com a folha de novembro vai para o III; sem ela, fica no V com aviso", () => {
    const comNov = [...historico, { competencia: "2026-11-01", receita: "40000.00", folha: "12000.00" }];
    const ok = aliquotaParaNotas({ competencia: "2026-11-01", historico: comNov, receitaDoMes: "0", inicioAtividade: null, anexos: ["V_fator_r"] });
    expect(ok.fatorR).toBe("30.00");
    expect(ok.aliquotas[0]!.anexo).toBe("III");
    const sem = aliquotaParaNotas({ competencia: "2026-11-01", historico, receitaDoMes: "40000.00", inicioAtividade: null, anexos: ["V_fator_r"] });
    expect(sem.aliquotas[0]!.anexo).toBe("V");
    expect(sem.avisos.join(" ")).toMatch(/fator R/);
  });

  it("falta mês no histórico: incompleto", () => {
    const a = aliquotaParaNotas({ competencia: "2026-11-01", historico: historico.slice(2), receitaDoMes: "40000.00", inicioAtividade: null, anexos: ["III"] });
    expect(a.incompleto).toBe(true);
    expect(a.mesesSemDado).toEqual(["2025-12-01", "2026-01-01"]);
  });
});

describe("alíquota guardada na emissão", () => {
  it("escolhe pelo anexo do serviço e arredonda em 2 casas", async () => {
    const { aliquotaDaNota } = await import("@/lib/das/aliquota-nota");
    const linhas = [{ anexo: "III", aliquota: "9.9049" }, { anexo: "IV", aliquota: "7.5000" }];
    expect(aliquotaDaNota(linhas, "07")).toBe("9.90");
    expect(aliquotaDaNota(linhas, "14")).toBe("7.50");
    expect(aliquotaDaNota(linhas, "09")).toBeNull(); // V_fator_r não guardado: fica a do cadastro
    expect(aliquotaDaNota(linhas, null)).toBeNull(); // duas linhas e sem atividade: não chuta
    expect(aliquotaDaNota([{ anexo: "III", aliquota: 6 }], null)).toBe("6.00");
    expect(aliquotaDaNota([], "07")).toBeNull();
  });
});
