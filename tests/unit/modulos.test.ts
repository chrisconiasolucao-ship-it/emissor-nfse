import { describe, expect, it } from "vitest";
import { temModulo, type Perfil } from "@/lib/auth/permissoes";
import { destinoAoEntrar, moduloDoCaminho, moduloDoMenu, modulosValendo } from "@/lib/modulos";

describe("módulos (0029)", () => {
  it("separa as telas de cada módulo e deixa as de todos sem módulo", () => {
    expect(moduloDoCaminho("/notas/nova")).toBe("emissor");
    expect(moduloDoCaminho("/painel")).toBe("emissor");
    expect(moduloDoCaminho("/rad")).toBe("rad");
    expect(moduloDoCaminho("/rad/creditos")).toBe("rad");
    expect(moduloDoCaminho("/api/rad/consultar")).toBe("rad");
    expect(moduloDoCaminho("/das")).toBe("das");
    expect(moduloDoCaminho("/radar")).toBeNull();
    expect(moduloDoCaminho("/empresas")).toBeNull();
    expect(moduloDoCaminho("/contas")).toBeNull();
    expect(moduloDoCaminho("/inicio")).toBeNull();
  });

  it("vale só o liberado e dentro da data, na ordem do produto", () => {
    const linhas = [
      { modulo: "das", liberado: true, ate: null },
      { modulo: "rad", liberado: true, ate: "2026-11-30" },
      { modulo: "emissor", liberado: true, ate: "2026-12-01" },
    ];
    expect(modulosValendo(linhas, "2026-12-01")).toEqual(["emissor", "das"]);
    expect(modulosValendo([{ modulo: "emissor", liberado: false, ate: null }], "2026-12-01")).toEqual([]);
  });

  it("entra direto com um módulo e escolhe com dois ou mais", () => {
    expect(destinoAoEntrar(["emissor"])).toBe("/painel");
    expect(destinoAoEntrar(["rad"])).toBe("/rad");
    expect(destinoAoEntrar(["emissor", "rad"])).toBe("/inicio");
    expect(destinoAoEntrar([])).toBe("/inicio");
  });

  it("menu: tela do módulo manda; tela de todos fica no último usado", () => {
    expect(moduloDoMenu("/rad", ["emissor", "rad"], "emissor")).toBe("rad");
    expect(moduloDoMenu("/empresas", ["emissor", "rad"], "rad")).toBe("rad");
    expect(moduloDoMenu("/empresas", ["emissor", "rad"], "das")).toBe("emissor");
    expect(moduloDoMenu("/empresas", [], null)).toBeNull();
  });

  it("perfil sem lista de módulos continua só com o emissor", () => {
    const p: Perfil = { usuarioId: "u", papel: "escritorio_admin", empresaId: null, ativo: true, contaId: "C", empresasDaConta: [] };
    expect(temModulo(p, "emissor")).toBe(true);
    expect(temModulo(p, "rad")).toBe(false);
    expect(temModulo({ ...p, modulos: ["rad"] }, "emissor")).toBe(false);
  });
});
