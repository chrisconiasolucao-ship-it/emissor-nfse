import { describe, expect, it } from "vitest";
import { situacaoDoTeste, textoDoPrazo, vencimentoDaAssinatura } from "@/lib/teste-emissao";
import { modulosValendo } from "@/lib/modulos";

const busca = { modulo: "busca", liberado: true, ate: null };
const emissor = (liberado: boolean, ate: string | null) => ({ modulo: "emissor", liberado, ate });
const HOJE = "2027-01-02";

describe("teste grátis da emissão (0049)", () => {
  it("oferece só a quem tem a busca, não tem o emissor e nunca testou", () => {
    expect(situacaoDoTeste([busca, emissor(false, null)], null, HOJE)).toEqual({ tipo: "oferta" });
    expect(situacaoDoTeste([busca], null, HOJE)).toEqual({ tipo: "oferta" });
    expect(situacaoDoTeste([emissor(true, null)], null, HOJE)).toEqual({ tipo: "nenhuma" });
    expect(situacaoDoTeste([emissor(true, "2027-03-01")], null, HOJE)).toEqual({ tipo: "nenhuma" }); // data dada pelo dono, não é teste
    expect(situacaoDoTeste([{ modulo: "das", liberado: true, ate: null }], null, HOJE)).toEqual({ tipo: "nenhuma" });
  });

  it("o último dia ainda emite; no dia seguinte volta a só buscar, sem nova oferta", () => {
    const m = [busca, emissor(true, "2027-01-09")];
    expect(situacaoDoTeste(m, "2027-01-09", HOJE)).toEqual({ tipo: "testando", ate: "2027-01-09", dias: 7 });
    expect(situacaoDoTeste(m, "2027-01-09", "2027-01-09")).toEqual({ tipo: "testando", ate: "2027-01-09", dias: 0 });
    expect(situacaoDoTeste(m, "2027-01-09", "2027-01-10")).toEqual({ tipo: "terminou", ate: "2027-01-09" });
    expect(modulosValendo(m, "2027-01-09")).toEqual(["emissor"]);
    expect(modulosValendo(m, "2027-01-10")).toEqual(["busca"]);
  });

  it("contratou (sem data de fim): não mostra mais nada do teste", () => {
    expect(situacaoDoTeste([busca, emissor(true, null)], "2027-01-09", HOJE)).toEqual({ tipo: "nenhuma" });
  });

  it("1º vencimento no fim do teste, com pelo menos 3 dias para pagar", () => {
    expect(vencimentoDaAssinatura({ tipo: "testando", ate: "2027-01-09", dias: 7 }, HOJE)).toBe("2027-01-09");
    expect(vencimentoDaAssinatura({ tipo: "testando", ate: "2027-01-03", dias: 1 }, HOJE)).toBe("2027-01-05");
    expect(vencimentoDaAssinatura({ tipo: "terminou", ate: "2026-12-20" }, HOJE)).toBe("2027-01-05");
    expect(vencimentoDaAssinatura({ tipo: "oferta" }, HOJE)).toBe("2027-01-05");
  });

  it("prazo em palavras", () => {
    expect([7, 1, 0].map(textoDoPrazo)).toEqual(["faltam 7 dias", "termina amanhã", "termina hoje"]);
  });
});
