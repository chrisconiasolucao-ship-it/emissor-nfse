import { describe, expect, it } from "vitest";
import type { Perfil } from "@/lib/auth/permissoes";
import { conferirMudanca, podeGerirUsuariosDaConta, type PessoaConta } from "@/lib/auth/usuarios-conta";

const dono: Perfil = { usuarioId: "D", papel: "escritorio_admin", empresaId: null, ativo: true, contaId: "C0", empresasDaConta: [], dono: true };
const admin: Perfil = { ...dono, usuarioId: "A", contaId: "C1", dono: false };

const a1: PessoaConta = { usuario_id: "a1", papel: "escritorio_admin", ativo: true };
const a2: PessoaConta = { usuario_id: "a2", papel: "escritorio_admin", ativo: true };
const op: PessoaConta = { usuario_id: "op", papel: "escritorio_operador", ativo: true };
const cli: PessoaConta = { usuario_id: "cl", papel: "cliente_usuario", ativo: true };

describe("usuários do escritório", () => {
  it("só o dono do produto gerencia, por enquanto (escritório ainda não vê)", () => {
    expect(podeGerirUsuariosDaConta(dono, "C1")).toBe(true);
    expect(podeGerirUsuariosDaConta(admin, "C1")).toBe(false);
  });
  it("não deixa a conta sem administrador ativo", () => {
    expect(conferirMudanca("D", a1, [a1, op], { tipo: "ativo", ativo: false })).toMatch(/administrador/);
    expect(conferirMudanca("D", a1, [a1, op], { tipo: "papel", papel: "escritorio_operador" })).toMatch(/administrador/);
    expect(conferirMudanca("D", a1, [a1, a2, op], { tipo: "ativo", ativo: false })).toBeNull();
    expect(conferirMudanca("D", op, [a1, op], { tipo: "ativo", ativo: false })).toBeNull();
    expect(conferirMudanca("D", op, [a1, op], { tipo: "papel", papel: "escritorio_admin" })).toBeNull();
  });
  it("não mexe no próprio acesso nem troca papel de usuário de empresa", () => {
    expect(conferirMudanca("a1", a1, [a1, a2], { tipo: "ativo", ativo: false })).toMatch(/próprio/);
    expect(conferirMudanca("D", cli, [a1, cli], { tipo: "papel", papel: "escritorio_admin" })).toMatch(/escritório/);
    expect(conferirMudanca("D", cli, [a1, cli], { tipo: "ativo", ativo: false })).toBeNull();
  });
});
