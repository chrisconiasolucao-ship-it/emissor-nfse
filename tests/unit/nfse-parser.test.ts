import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { lerNfse } from "@/lib/nfse/nfse-parser";

describe("lerNfse (AT-019)", () => {
  it("lê a NFS-e 170 como modelo de nota", () => {
    const m = lerNfse(readFileSync(resolve(__dirname, "../fixtures/nfse-170.xml"), "utf8"));
    expect(m.chaveAcesso).toHaveLength(50);
    expect(m.numeroNfse).toBe("170");
    expect(m.competencia).toBe("2026-11-01");
    expect(m.prestadorCnpj).toBe("11222333000181");
    expect(m.tomador).toMatchObject({ tipoDocumento: "CPF", documento: "52998224725", nome: "MARIA DE TESTE" });
    expect(m.tomador?.endereco?.cep).toBe("96400000");
    expect(m.servico).toMatchObject({ codigoTributacaoNacional: "010601", codigoNbs: "113032000" });
    expect(m.valorServico).toBe("1350.00");
    expect(m.issRetido).toBe(false);
  });
  it("recusa XML que não é NFS-e", () => {
    expect(() => lerNfse("<nota><x>1</x></nota>")).toThrow();
  });
});

describe("descontos no modelo (18/12/2026)", () => {
  it("lê vDescIncond e vDescCond; sem o grupo fica 0.00", async () => {
    const { lerNfse } = await import("@/lib/nfse/nfse-parser");
    const { montarDps } = await import("@/lib/nfse/dps-builder");
    const { xml } = montarDps({
      ambiente: "restrita", leiaute: "1.01", emitidaEm: new Date("2026-12-10T12:00:00Z"), serie: "900", numero: 1, competencia: "2026-12-01",
      prestador: { cnpj: "11222333000181", codMunicipio: "4301602", opSimpNac: 3, aliquotaSimples: "6.00" },
      tomador: { tipoDocumento: "CPF", documento: "52998224725", nome: "MARIA" },
      servico: { codMunicipioPrestacao: "4301602", codigoTributacaoNacional: "010601", descricao: "Serviço" },
      valores: { valorServico: "500.00", issRetido: false, descontoIncondicionado: "25.00", descontoCondicionado: "5.50" },
    });
    const m = lerNfse(xml);
    expect(m.descontoIncondicionado).toBe("25.00");
    expect(m.descontoCondicionado).toBe("5.50");
    const sem = lerNfse(xml.replace(/<vDescCondIncond>.*<\/vDescCondIncond>/, ""));
    expect(sem.descontoIncondicionado).toBe("0.00");
  });
});
