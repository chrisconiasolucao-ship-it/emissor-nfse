import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ExtratoInvalido, lerExtratoPgdas } from "@/lib/das/extrato-pgdas";

/** Texto tirado dos extratos reais (PA 09/2026) com o unpdf, com nome, CNPJ e município trocados por fictícios. */
async function texto(arquivo: string): Promise<string> {
  return readFileSync(resolve(__dirname, "../fixtures/pgdas", arquivo.replace(".pdf", ".txt")), "utf8");
}

describe("extrato do PGDAS-D", () => {
  it("lê o extrato de serviço (Anexo III)", async () => {
    const e = lerExtratoPgdas(await texto("extrato-anexo-iii.pdf"));
    expect(e.cnpjBasico).toBe("11222333");
    expect(e.periodo).toBe("2026-09-01");
    expect(e.receitaDoPeriodo).toBe("51498.00");
    expect(e.rbt12).toBe("511513.09");
    expect(e.receitas).toHaveLength(21);
    expect(e.receitas[0]).toEqual({ competencia: "2025-01-01", receita: "21310.00" });
    expect(e.receitas.at(-1)).toEqual({ competencia: "2026-09-01", receita: "51498.00" });
    expect(e.folhas).toEqual([]);
    // RBT12 = soma dos 12 meses antes do PA
    const soma = e.receitas.filter((r) => r.competencia >= "2025-09-01" && r.competencia < "2026-09-01").reduce((a, r) => a + Math.round(Number(r.receita) * 100), 0);
    expect((soma / 100).toFixed(2)).toBe(e.rbt12);
  });

  it("lê o extrato de comércio (Anexo I)", async () => {
    const e = lerExtratoPgdas(await texto("extrato-anexo-i.pdf"));
    expect(e.cnpjBasico).toBe("44555666");
    expect(e.rbt12).toBe("3115087.04");
    expect(e.totalDas).toBe("20771.36");
    expect(e.receitas.find((r) => r.competencia === "2026-05-01")?.receita).toBe("442399.30");
  });

  it("recusa o que não é extrato", () => {
    expect(() => lerExtratoPgdas("qualquer coisa")).toThrow(ExtratoInvalido);
  });
});
