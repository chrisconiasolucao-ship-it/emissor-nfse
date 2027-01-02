import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const chave = Buffer.alloc(32, 7).toString("base64");
vi.mock("@/lib/config", () => ({ config: () => ({ CERT_MASTER_KEY: chave, CERT_KEY_VERSION: 1 }) }));
import type { SupabaseClient } from "@supabase/supabase-js";
import { cnpjQueDeclara, credencialDaEmpresa, situacaoPropria } from "@/app/(app)/das/pgdas";
import { chaveMestra, cifrarTexto } from "@/lib/crypto/cert-vault";
import { obterToken } from "@/lib/das/receita-integra";

const MATRIZ = "12345678000190";
const FILIAL = "12345678000270";
type Linha = Record<string, unknown>;
type Erro = { code: string; message: string };

/** Banco de mentira: aplica os filtros eq e like, como o Supabase. */
function banco(tabelas: Record<string, Linha[] | Erro>) {
  return { from(t: string) {
    const conteudo = tabelas[t] ?? [];
    const error = Array.isArray(conteudo) ? null : conteudo;
    let linhas = Array.isArray(conteudo) ? conteudo : [];
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { linhas = linhas.filter((l) => l[c] === v); return q; },
      like: (c: string, v: string) => { linhas = linhas.filter((l) => String(l[c]).startsWith(v.replace("%", ""))); return q; },
      maybeSingle: async () => ({ data: error ? null : linhas[0] ?? null, error }),
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: error ? null : linhas, error }).then(ok),
    };
    return q;
  } } as unknown as SupabaseClient;
}
const linha = (documento: string, id: string, extra: Linha) => ({ documento_autor: documento, client_id: id, client_secret_cripto: cifrarTexto(`segredo-${id}`, chaveMestra(chave), 1), ...extra });
const escritorio = linha("11222333000181", "escritorio", { conta_id: "A" });
const propria = linha(MATRIZ, "propria", { conta_id: "A", cnpj_base: "12345678" });

describe("credencial da Receita: da empresa ou do escritório", () => {
  const db = banco({ receita_credencial: [escritorio], receita_credencial_empresa: [propria] });

  it("com credencial própria, o autor é a própria empresa; a filial usa a da matriz", async () => {
    for (const cnpj of [MATRIZ, FILIAL]) {
      expect(await credencialDaEmpresa(db, { cnpj, contaId: "A" })).toEqual({ documentoAutor: MATRIZ, clientId: "propria", clientSecret: "segredo-propria" });
    }
  });

  it("sem credencial própria, vale a do escritório", async () => {
    expect((await credencialDaEmpresa(db, { cnpj: "99888777000166", contaId: "A" }))?.clientId).toBe("escritorio");
  });

  it("a mesma empresa em outro escritório não enxerga a credencial", async () => {
    expect(await credencialDaEmpresa(db, { cnpj: MATRIZ, contaId: "B" })).toBeNull();
  });

  it("sem o SQL 0048, segue com a do escritório; outra falha do banco não troca de credencial calada", async () => {
    const semSql = banco({ receita_credencial: [escritorio], receita_credencial_empresa: { code: "PGRST205", message: "não existe" } });
    expect((await credencialDaEmpresa(semSql, { cnpj: MATRIZ, contaId: "A" }))?.clientId).toBe("escritorio");
    expect((await situacaoPropria(semSql, { cnpj: MATRIZ, contaId: "A" })).semSql).toBe(true);
    const fora = banco({ receita_credencial: [escritorio], receita_credencial_empresa: { code: "57014", message: "tempo esgotado" } });
    await expect(credencialDaEmpresa(fora, { cnpj: MATRIZ, contaId: "A" })).rejects.toThrow();
  });

  it("quem declara é a matriz ativa da conta; sem ela, a própria empresa", async () => {
    const emp = (id: string, cnpj: string, conta_id = "A", ativa = true) => ({ id, cnpj, conta_id, ativa, cod_municipio: null });
    const filial = { id: "f", cnpj: FILIAL, contaId: "A" };
    expect(await cnpjQueDeclara(banco({ empresa: [emp("f", FILIAL), emp("m", MATRIZ.slice(0, 8) + "000190")] }), filial)).toMatchObject({ id: "m" });
    expect(await cnpjQueDeclara(banco({ empresa: [emp("f", FILIAL), emp("m", MATRIZ, "B")] }), filial)).toMatchObject({ id: "f" });
  });

  it("o token guardado não serve para o mesmo Client ID com outro Client Secret", async () => {
    const aceita = vi.fn(async () => new Response(JSON.stringify({ access_token: "T", expires_in: 3600 }), { status: 200 }));
    const recusa = vi.fn(async () => new Response("{}", { status: 401 }));
    const c = { clientId: "mesmo-id", clientSecret: "certo", documentoAutor: MATRIZ };
    await obterToken(c, aceita as unknown as typeof fetch);
    await expect(obterToken({ ...c, clientSecret: "errado" }, recusa as unknown as typeof fetch)).rejects.toThrow(/recusou/);
    expect(recusa).toHaveBeenCalledTimes(1);
  });
});
