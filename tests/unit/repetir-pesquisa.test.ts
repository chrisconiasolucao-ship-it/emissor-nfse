import { describe, expect, it } from "vitest";
import { confere, ordenar, type LinhaEscolher } from "@/app/(app)/notas/repetir/escolher";

const linha = (p: Partial<LinhaEscolher>): LinhaEscolher => ({
  chave: p.tomadorNome ?? "x", tomadorNome: "", tomadorDocumento: "", servico: "13.03.01", descricao: "Ensaio fotográfico.",
  valor: 0, valorTexto: "", origemSistema: false, origemTexto: "ADN nº 2026000000344", jaRepetida: false, impedimento: null, bloqueada: false, ...p,
});

const linhas = [
  linha({ tomadorNome: "LUCAS FREITAS SAF", tomadorDocumento: "040.583.441-13", valor: 440 }),
  linha({ tomadorNome: "Ândrea Lima", tomadorDocumento: "111.222.333-44", valor: 72, descricao: "Book de gestante" }),
  linha({ tomadorNome: "BRUNA FRANCO DA SILVA", tomadorDocumento: "034.773.050-78", valor: 340 }),
];

describe("repetir mês anterior: pesquisa e ordem", () => {
  it("ordena por tomador de A a Z sem ligar para acento e maiúscula", () => {
    expect(ordenar(linhas, "tomador", true).map((l) => l.tomadorNome)).toEqual(["Ândrea Lima", "BRUNA FRANCO DA SILVA", "LUCAS FREITAS SAF"]);
    expect(ordenar(linhas, "tomador", false)[0]!.tomadorNome).toBe("LUCAS FREITAS SAF");
  });
  it("ordena por valor como número", () => {
    expect(ordenar(linhas, "valor", false).map((l) => l.valor)).toEqual([440, 340, 72]);
  });
  it("pesquisa por nome sem acento, por partes e por descrição", () => {
    expect(linhas.filter((l) => confere(l, "andrea")).length).toBe(1);
    expect(linhas.filter((l) => confere(l, "bruna silva")).length).toBe(1);
    expect(linhas.filter((l) => confere(l, "gestante")).length).toBe(1);
    expect(linhas.filter((l) => confere(l, "")).length).toBe(3);
  });
  it("pesquisa CPF com ou sem pontos", () => {
    expect(linhas.filter((l) => confere(l, "04058344113")).map((l) => l.tomadorNome)).toEqual(["LUCAS FREITAS SAF"]);
    expect(linhas.filter((l) => confere(l, "034.773")).map((l) => l.tomadorNome)).toEqual(["BRUNA FRANCO DA SILVA"]);
  });
});
