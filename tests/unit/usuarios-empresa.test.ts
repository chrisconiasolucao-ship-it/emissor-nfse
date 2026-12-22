import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Perfil } from "@/lib/auth/permissoes";
import { conferirEdicao, type UsuarioEmpresa } from "@/lib/auth/usuarios-empresa";

const E1 = "11111111-1111-4111-8111-111111111111";
const E2 = "22222222-2222-4222-8222-222222222222";
const U1 = "33333333-3333-4333-8333-333333333333";
const escritorio: Perfil = { usuarioId: "A", papel: "escritorio_admin", empresaId: null, ativo: true, contaId: "C1", empresasDaConta: [E1] };
const cliente: Perfil = { usuarioId: "K", papel: "cliente_admin", empresaId: E1, ativo: true, contaId: "C1", empresasDaConta: [] };
const alvo: UsuarioEmpresa = { usuario_id: U1, empresa_id: E1, papel: "cliente_usuario", ativo: true, email: "ana@x.com" };
const novo = { papel: "cliente_admin", ativo: true, email: "ana@x.com" } as const;

const f = vi.hoisted(() => ({
  perfil: null as unknown, linha: {} as Record<string, unknown>, repetidos: 0, erroUpdate: null as null | { message: string }, entrou: true,
  update: vi.fn(), auth: vi.fn(), link: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/lib/auth/sessao", () => ({ perfilAtual: async () => f.perfil }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServidor: vi.fn() }));
vi.mock("@/lib/auditoria/audit", () => ({ auditar: vi.fn(), ipDe: () => null }));
vi.mock("@/lib/auth/link-acesso", () => ({ linkDeAcesso: f.link, entregarLink: async () => "Link enviado." }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: f.linha }) }),
        ilike: () => ({ neq: async () => ({ count: f.repetidos }) }),
      }),
      update: (c: unknown) => { f.update(c); return { eq: async () => ({ error: f.erroUpdate }) }; },
    }),
    auth: { admin: { updateUserById: async (_: string, c: { email: string }) => { f.auth(c.email); return { data: { user: { last_sign_in_at: f.entrou ? "2026-12-01" : null } }, error: null }; } } },
  }),
}));

const salvar = async (campos: Record<string, string>) => {
  const { editarUsuario } = await import("@/app/(app)/empresas/actions");
  const form = new FormData();
  for (const [k, v] of Object.entries({ usuario_id: U1, nome: "Ana", ...campos })) form.set(k, v);
  return editarUsuario({}, form);
};

describe("editar usuário da empresa: regras", () => {
  it("administrador do escritório e da própria empresa podem", () => {
    expect(conferirEdicao(escritorio, alvo, novo)).toBeNull();
    expect(conferirEdicao(cliente, alvo, novo)).toBeNull();
  });
  it("operador, usuário comum e quem é de outra empresa não podem", () => {
    expect(conferirEdicao({ ...escritorio, papel: "escritorio_operador" }, alvo, novo)).toMatch(/não pode/);
    expect(conferirEdicao({ ...cliente, papel: "cliente_usuario" }, alvo, novo)).toMatch(/não pode/);
    expect(conferirEdicao(escritorio, { ...alvo, empresa_id: E2 }, novo)).toMatch(/não pode/);
    expect(conferirEdicao(cliente, { ...alvo, empresa_id: E2 }, novo)).toMatch(/não pode/);
  });
  it("não mexe em usuário do escritório por aqui", () => {
    expect(conferirEdicao(escritorio, { ...alvo, empresa_id: null, papel: "escritorio_operador" }, novo)).toMatch(/não encontrado/);
  });
  it("no próprio cadastro só o nome muda", () => {
    const eu = { ...alvo, usuario_id: "K", papel: "cliente_admin" };
    expect(conferirEdicao(cliente, eu, novo)).toBeNull();
    expect(conferirEdicao(cliente, eu, { ...novo, papel: "cliente_usuario" })).toMatch(/próprio/);
    expect(conferirEdicao(cliente, eu, { ...novo, ativo: false })).toMatch(/próprio/);
    expect(conferirEdicao(cliente, eu, { ...novo, email: "outro@x.com" })).toMatch(/próprio/);
  });
});

describe("editar usuário da empresa: gravação", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(f, { perfil: escritorio, linha: { ...alvo, nome: "Ana" }, repetidos: 0, erroUpdate: null, entrou: true });
    f.link.mockResolvedValue({ link: "https://x/convite", usuarioId: U1 });
  });
  it("troca só o perfil, sem mexer no login", async () => {
    const r = await salvar({ papel: "cliente_admin", ativo: "sim", email: "ana@x.com" });
    expect(r.mensagem).toMatch(/agora tem o perfil Administrador/);
    expect(f.update).toHaveBeenCalledWith({ nome: "Ana", email: "ana@x.com", papel: "cliente_admin", ativo: true });
    expect(f.auth).not.toHaveBeenCalled();
  });
  it("não aceita papel do escritório", async () => {
    expect((await salvar({ papel: "escritorio_admin" })).erro).toBeTruthy();
    expect(f.update).not.toHaveBeenCalled();
  });
  it("troca o e-mail também no login; quem nunca entrou recebe link novo", async () => {
    expect((await salvar({ email: " Nova@X.com " })).mensagem).toMatch(/mesma senha/);
    expect(f.auth).toHaveBeenCalledWith("nova@x.com");
    expect(f.link).not.toHaveBeenCalled();
    f.entrou = false;
    expect((await salvar({ email: "nova@x.com" })).mensagem).toMatch(/Link enviado/);
  });
  it("recusa e-mail de outra pessoa", async () => {
    f.repetidos = 1;
    expect((await salvar({ email: "beto@x.com" })).erro).toMatch(/já tem acesso/);
    expect(f.auth).not.toHaveBeenCalled();
  });
  it("se o cadastro não gravar, o login volta ao e-mail antigo", async () => {
    f.erroUpdate = { message: "falhou" };
    expect((await salvar({ email: "nova@x.com" })).erro).toBe("falhou");
    expect(f.auth.mock.calls).toEqual([["nova@x.com"], ["ana@x.com"]]);
  });
});
