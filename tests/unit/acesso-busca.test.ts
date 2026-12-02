import { describe, expect, it } from "vitest";
import { podeBuscarEBaixar, podeCancelarOuSubstituir, podeEmitir, type Perfil } from "@/lib/auth/permissoes";
import { destinoAoEntrar, moduloDoMenu, modulosDoCaminho, modulosValendo } from "@/lib/modulos";
import { trilhaBusca, type EmpresaTrilha } from "@/lib/trilha-busca";

const base: Perfil = { usuarioId: "u", papel: "escritorio_admin", empresaId: null, ativo: true, contaId: "C", empresasDaConta: ["E1"] };
const soBusca: Perfil = { ...base, modulos: ["busca"] };

describe("acesso só para buscar no ADN e baixar em lote (0034)", () => {
  it("telas de busca e lote abrem com o emissor ou com a busca; o resto do emissor não", () => {
    expect(modulosDoCaminho("/importar")).toEqual(["emissor", "busca"]);
    expect(modulosDoCaminho("/baixar")).toEqual(["emissor", "busca"]);
    expect(modulosDoCaminho("/api/notas/lote")).toEqual(["emissor", "busca"]);
    expect(modulosDoCaminho("/comecar")).toEqual(["emissor", "busca"]);
    expect(modulosDoCaminho("/relatorios")).toEqual(["emissor", "busca"]);
    expect(modulosDoCaminho("/relatorios/faturamento")).toEqual(["emissor", "busca"]);
    for (const t of ["/painel", "/notas", "/notas/nova", "/notas/repetir", "/tomadores", "/servicos", "/cadastros"]) {
      expect(modulosDoCaminho(t)).toEqual(["emissor"]);
    }
    expect(modulosDoCaminho("/empresas/nova")).toBeNull();
  });

  it("quem tem o emissor não vê a busca como módulo à parte", () => {
    const linhas = [{ modulo: "emissor", liberado: true, ate: null }, { modulo: "busca", liberado: true, ate: null }];
    expect(modulosValendo(linhas, "2026-12-02")).toEqual(["emissor"]);
    expect(modulosValendo([{ modulo: "emissor", liberado: false, ate: null }, { modulo: "busca", liberado: true, ate: null }], "2026-12-02")).toEqual(["busca"]);
  });

  it("entra direto na trilha e o menu fica no módulo da busca", () => {
    expect(destinoAoEntrar(["busca"])).toBe("/comecar");
    expect(moduloDoMenu("/importar", ["busca"], null)).toBe("busca");
    expect(moduloDoMenu("/importar", ["emissor"], null)).toBe("emissor");
  });

  it("busca e baixa, mas não emite, não cancela e não substitui", () => {
    expect(podeBuscarEBaixar(soBusca, "E1")).toBe(true);
    expect(podeBuscarEBaixar(soBusca, "E2")).toBe(false);
    expect(podeEmitir(soBusca, "E1")).toBe(false);
    expect(podeCancelarOuSubstituir(soBusca, "E1")).toBe(false);
    expect(podeEmitir(base, "E1")).toBe(true);
    expect(podeBuscarEBaixar(base, "E1")).toBe(true);
    expect(podeBuscarEBaixar({ ...base, modulos: ["das"] }, "E1")).toBe(false);
  });
});

describe("trilha de primeiros passos", () => {
  const e = (x: Partial<EmpresaTrilha> = {}): EmpresaTrilha => ({ id: "E1", nome: "A", cnpj: "1", certificado: false, certificadoAte: null, ultimaBusca: null, ultimoLote: null, ...x });

  it("começa no cadastro da empresa", () => {
    const t = trilhaBusca([], true);
    expect(t.atual).toBe(0);
    expect(t.feitos).toBe(0);
    expect(t.pronto).toBe(false);
  });

  it("anda passo a passo até ficar pronta", () => {
    expect(trilhaBusca([e()], true).atual).toBe(1);
    expect(trilhaBusca([e({ certificado: true })], true).atual).toBe(2);
    expect(trilhaBusca([e({ certificado: true }), e({ id: "E2" })], true).atual).toBe(1);
    expect(trilhaBusca([e({ certificado: true, ultimaBusca: "2026-12-02T10:00:00Z" })], true).atual).toBe(3);
    const fim = trilhaBusca([e({ certificado: true, ultimaBusca: "x", ultimoLote: "y" })], true);
    expect(fim.pronto).toBe(true);
    expect(fim.feitos).toBe(4);
  });
});
