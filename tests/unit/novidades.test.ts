import { describe, expect, it } from "vitest";
import { NOVIDADES, novidadesDoPerfil } from "@/lib/novidades/lista";
import type { Perfil } from "@/lib/auth/permissoes";

const base: Perfil = { usuarioId: "u", papel: "escritorio_admin", empresaId: null, ativo: true, contaId: "c", empresasDaConta: [], modulos: ["emissor"] };
const ids = (p: Perfil, criado: string | null = "2026-11-01T12:00:00Z") => novidadesDoPerfil(p, criado).map((n) => n.id);

describe("novidades", () => {
  it("ids únicos", () => {
    expect(new Set(NOVIDADES.map((n) => n.id)).size).toBe(NOVIDADES.length);
  });
  it("escritório vê todas, as mais novas primeiro, com o painel de acompanhar", () => {
    const n = novidadesDoPerfil(base, "2026-11-01T12:00:00Z");
    expect(n.map((x) => x.id)).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas", "2026-12-arquivar-servicos", "2026-12-editar-usuario-empresa", "2026-12-dados-obra", "2026-12-descontos-nota", "2026-12-regime-normal", "2026-12-repetir-pesquisa", "2026-12-suporte-whatsapp", "2026-12-boletos", "2026-12-planilha-clientes", "2026-12-empresa-outro-escritorio", "2026-12-agendar-notas"]);
    expect(n.find((x) => x.id === "2026-12-agendar-notas")!.link).toBe("/agendadas/acompanhar");
  });
  it("cliente não vê a troca de escritório nem o Regime Normal (cadastro é do escritório), e Agendar abre a tela dele", () => {
    const n = novidadesDoPerfil({ ...base, papel: "cliente_admin", empresaId: "e" }, null);
    expect(n.map((x) => [x.id, x.link])).toEqual([["2026-12-indop-na-nota", "/notas/nova"], ["2026-12-apagar-notas", "/notas?de=&ate="], ["2026-12-arquivar-servicos", "/servicos"], ["2026-12-editar-usuario-empresa", "/empresas/e"], ["2026-12-dados-obra", "/notas/nova"], ["2026-12-descontos-nota", "/notas/nova"], ["2026-12-repetir-pesquisa", "/notas/repetir"], ["2026-12-suporte-whatsapp", "/ajuda#suporte"], ["2026-12-boletos", "/agendadas?boletos=1"], ["2026-12-planilha-clientes", "/notas/planilha"], ["2026-12-agendar-notas", "/agendadas"]]);
  });
  it("acesso só busca não vê Agendar", () => {
    expect(ids({ ...base, modulos: ["busca"] })).toEqual(["2026-12-editar-usuario-empresa", "2026-12-suporte-whatsapp", "2026-12-empresa-outro-escritorio"]);
  });
  it("usuário criado depois da novidade não vê", () => {
    expect(ids(base, "2026-12-30T12:00:00Z")).toEqual([]);
    expect(ids(base, "2026-12-28T12:00:00Z")).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas"]);
    expect(ids(base, "2026-12-23T12:00:00Z")).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas", "2026-12-arquivar-servicos"]);
    expect(ids(base, "2026-12-19T12:00:00Z")).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas", "2026-12-arquivar-servicos", "2026-12-editar-usuario-empresa", "2026-12-dados-obra"]);
    expect(ids(base, "2026-12-18T12:00:00Z")).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas", "2026-12-arquivar-servicos", "2026-12-editar-usuario-empresa", "2026-12-dados-obra", "2026-12-descontos-nota"]);
    expect(ids(base, "2026-12-16T12:00:00Z")).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas", "2026-12-arquivar-servicos", "2026-12-editar-usuario-empresa", "2026-12-dados-obra", "2026-12-descontos-nota", "2026-12-regime-normal"]);
    expect(ids(base, "2026-12-15T12:00:00Z")).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas", "2026-12-arquivar-servicos", "2026-12-editar-usuario-empresa", "2026-12-dados-obra", "2026-12-descontos-nota", "2026-12-regime-normal", "2026-12-repetir-pesquisa"]);
    expect(ids(base, "2026-12-08T12:00:00Z")).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas", "2026-12-arquivar-servicos", "2026-12-editar-usuario-empresa", "2026-12-dados-obra", "2026-12-descontos-nota", "2026-12-regime-normal", "2026-12-repetir-pesquisa", "2026-12-suporte-whatsapp"]);
    expect(ids(base, "2026-12-05T12:00:00Z")).toEqual(["2026-12-indop-na-nota", "2026-12-apagar-notas", "2026-12-arquivar-servicos", "2026-12-editar-usuario-empresa", "2026-12-dados-obra", "2026-12-descontos-nota", "2026-12-regime-normal", "2026-12-repetir-pesquisa", "2026-12-suporte-whatsapp", "2026-12-boletos", "2026-12-planilha-clientes"]);
    expect(ids(base, "2026-12-04T23:00:00Z")).toHaveLength(13); // 20h em Brasília, mesmo dia
  });
});
