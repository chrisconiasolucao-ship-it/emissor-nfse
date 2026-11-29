import { describe, expect, it } from "vitest";
import { contaEmite, podeCancelarOuSubstituir, podeCriarUsuario, podeGerirEmpresa, podeVer, type Perfil } from "@/lib/auth/permissoes";

const esc: Perfil = { usuarioId: "u", papel: "escritorio_admin", empresaId: null, ativo: true, contaId: "C1", empresasDaConta: ["A", "B"] };
const cli: Perfil = { usuarioId: "v", papel: "cliente_admin", empresaId: "A", ativo: true, contaId: "C1", empresasDaConta: [] };

describe("permissões por conta", () => {
  it("escritório só alcança empresas da própria conta", () => {
    expect(podeVer(esc, "A")).toBe(true);
    expect(podeVer(esc, "Z")).toBe(false);
    expect(podeGerirEmpresa(esc, "Z")).toBe(false);
    expect(podeCancelarOuSubstituir(esc, "Z")).toBe(false);
    expect(podeCriarUsuario(esc, "Z", "cliente_usuario")).toBe(false);
    expect(podeCriarUsuario(esc, "B", "cliente_usuario")).toBe(true);
    expect(podeCriarUsuario(esc, null, "escritorio_operador")).toBe(true);
  });
  it("cliente continua só na empresa dele", () => {
    expect(podeVer(cli, "A")).toBe(true);
    expect(podeVer(cli, "B")).toBe(false);
    expect(podeGerirEmpresa(cli, "A")).toBe(false);
  });
  it("emissão conforme a situação da conta", () => {
    const com = (situacao: NonNullable<Perfil["conta"]>["situacao"], cortesiaAte: string | null) => ({ ...esc, conta: { situacao, cortesiaAte } });
    expect(contaEmite(com("ativa", null), "2026-12-01")).toBe(true);
    expect(contaEmite(com("teste", "2026-12-01"), "2026-12-01")).toBe(true);
    expect(contaEmite(com("teste", "2026-11-30"), "2026-12-01")).toBe(false);
    expect(contaEmite(com("suspensa", null), "2026-12-01")).toBe(false);
  });
});
