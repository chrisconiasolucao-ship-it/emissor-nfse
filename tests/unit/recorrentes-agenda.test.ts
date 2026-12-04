import { describe, expect, it } from "vitest";
import { competenciaDe, descricaoDoMes, momentoDaCompetencia, proximaEmissao, somarMeses } from "@/lib/recorrentes/agenda";

describe("agenda das notas recorrentes", () => {
  it("soma meses virando o ano", () => {
    expect(somarMeses("2026-12-01", 1)).toBe("2027-01-01");
    expect(somarMeses("2027-01-01", -1)).toBe("2026-12-01");
  });

  it("competência pelo horário de Brasília", () => {
    expect(competenciaDe(new Date("2027-01-01T02:00:00Z"))).toBe("2026-12-01"); // 31/12 23h em Brasília
    expect(competenciaDe(new Date("2027-01-01T03:00:00Z"))).toBe("2027-01-01");
  });

  it("dia 31 vira o último dia do mês", () => {
    expect(momentoDaCompetencia("2027-02-01", 31, "08:00").toISOString()).toBe("2027-02-28T11:00:00.000Z");
    expect(momentoDaCompetencia("2028-02-01", 30, "08:00").toISOString()).toBe("2028-02-29T11:00:00.000Z");
  });

  it("próxima emissão ainda neste mês quando a hora não passou", () => {
    const r = proximaEmissao({ dia: 10, hora: "08:00", inicio: "2026-12-01", fim: null }, new Date("2026-12-04T15:00:00Z"));
    expect(r?.competencia).toBe("2026-12-01");
    expect(r?.em.toISOString()).toBe("2026-12-10T11:00:00.000Z");
  });

  it("dia que já passou neste mês vai para o mês seguinte (não emite atrasado sozinho)", () => {
    const r = proximaEmissao({ dia: 1, hora: "08:00", inicio: "2026-12-01", fim: null }, new Date("2026-12-04T15:00:00Z"));
    expect(r?.competencia).toBe("2027-01-01");
  });

  it("respeita o início no futuro, a última emitida e o fim", () => {
    const agora = new Date("2026-12-04T15:00:00Z");
    expect(proximaEmissao({ dia: 5, hora: "09:30", inicio: "2027-03-01", fim: null }, agora)?.competencia).toBe("2027-03-01");
    expect(proximaEmissao({ dia: 20, hora: "09:30", inicio: "2026-12-01", fim: null }, agora, "2026-12-01")?.competencia).toBe("2027-01-01");
    expect(proximaEmissao({ dia: 1, hora: "09:30", inicio: "2026-11-01", fim: "2026-12-01" }, agora)).toBeNull();
  });

  it("troca {mes} na descrição", () => {
    expect(descricaoDoMes("Honorários contábeis de {mes}", "2027-01-01")).toBe("Honorários contábeis de 01/2027");
  });
});
