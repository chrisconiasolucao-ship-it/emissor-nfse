import { describe, expect, it } from "vitest";
import { apagavel, impedimentoApagar } from "@/lib/notas/apagar";

describe("apagar notas", () => {
  it("rascunho e rejeitada por dado saem; emitida ou em envio, nunca", () => {
    expect(impedimentoApagar({ situacao: "rascunho" })).toBeNull();
    expect(impedimentoApagar({ situacao: "rejeitada", codigo_rejeicao: "CADASTRO" })).toBeNull();
    for (const situacao of ["na_fila", "enviando", "autorizada", "cancelada", "substituida", "importada"]) {
      expect(apagavel({ situacao })).toBe(false);
      expect(impedimentoApagar({ situacao })).toMatch(/só rascunho/);
    }
  });
  it("rejeitada que pode ter chegado à Receita fica", () => {
    for (const codigo_rejeicao of ["INDISPONIVEL", "DPS_DIVERGENTE"]) {
      expect(apagavel({ situacao: "rejeitada", codigo_rejeicao })).toBe(false);
      expect(impedimentoApagar({ situacao: "rejeitada", codigo_rejeicao })).toMatch(/Receita/);
    }
  });
  it("agendada: fica só enquanto o agendamento ainda vai emitir aquela competência", () => {
    const n = { situacao: "rascunho", competencia: "2026-12-01" };
    expect(impedimentoApagar({ ...n, recorrencia: { ativa: true, proxima_em: "2026-12-30T11:00:00Z" } })).toMatch(/Pause/);
    expect(impedimentoApagar({ ...n, recorrencia: { ativa: false, proxima_em: "2026-12-30T11:00:00Z" } })).toBeNull();
    expect(impedimentoApagar({ ...n, recorrencia: { ativa: true, proxima_em: "2027-01-30T11:00:00Z" } })).toBeNull();
  });
});
