import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({ config: () => ({ NFSE_IBSCBS_SIMPLES: "desligado" }) }));
import type { SupabaseClient } from "@supabase/supabase-js";
import { colunasIbsCbs, faltaIbsCbs, guardarIbsCbsNoServico, ibsCbsDoFormulario, levaIbsCbs } from "@/lib/nfse/ibscbs-nota";

/** Banco de mentira: devolve as linhas da tabela filtradas por eq/in e guarda os updates. */
let tabelas: Record<string, Record<string, unknown>[]>;
let updates: { tabela: string; valores: unknown }[];
function banco(): SupabaseClient {
  return {
    from(tabela: string) {
      let linhas = tabelas[tabela] ?? [];
      const q = {
        select: () => q,
        update: (valores: unknown) => { updates.push({ tabela, valores }); return q; },
        eq: (c: string, v: unknown) => { linhas = linhas.filter((l) => l[c] === v); return q; },
        in: (c: string, v: unknown[]) => { if (c !== "item") linhas = linhas.filter((l) => v.includes(l[c])); return q; },
        single: async () => ({ data: linhas[0] ?? null, error: null }),
        maybeSingle: async () => ({ data: linhas[0] ?? null, error: null }),
        then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: linhas, error: null }).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

const NBS = "115071000";
const nota = { empresa_id: "e", servico_id: "s", codigo_tributacao_nacional: "010601", codigo_nbs: NBS, competencia: "2026-12-01" };
const servico = (x: Record<string, unknown> = {}) => ({ id: "s", empresa_id: "e", ativo: true, codigo_tributacao_nacional: "010601", cclasstrib: null, cind_op: null, cativ_sn: null, ...x });
const escolha = { cclasstrib: "000001", cind_op: "050101" };

beforeEach(() => {
  updates = [];
  tabelas = {
    empresa: [{ id: "e", regime_ibscbs_sn: 1, cativ_sn: null }],
    servico: [servico()],
    correlacao_ibscbs: ["100301", "050101"].map((ind_op) => ({ nbs: NBS, ind_op, cclasstrib: "000001", inicio_vigencia: "2026-12-07" })),
    cclasstrib: [{ codigo: "000001", cst: "000" }, { codigo: "200052", cst: "200" }],
  };
});

describe("IBS/CBS na hora da emissão", () => {
  it("Presumido e Real levam; Simples com a chave desligada não leva nem é barrado", async () => {
    expect(levaIbsCbs("LUCRO_PRESUMIDO")).toBe(true);
    expect(levaIbsCbs("ME")).toBe(false);
    expect(await faltaIbsCbs(banco(), nota, "ME")).toBeNull();
  });
  it("serviço sem indicador: barra antes da fila e libera quando a nota traz o indicador", async () => {
    expect(await faltaIbsCbs(banco(), nota, "LUCRO_REAL")).toMatch(/cIndOp/);
    expect(await faltaIbsCbs(banco(), { ...nota, ...escolha }, "LUCRO_REAL")).toBeNull();
  });
  it("grava na nota só o que é diferente do cadastro", async () => {
    expect(await colunasIbsCbs(banco(), nota, "LUCRO_REAL", escolha)).toEqual(escolha);
    tabelas.servico = [servico({ cclasstrib: "000001", cind_op: "050101" })];
    expect(await colunasIbsCbs(banco(), nota, "LUCRO_REAL", escolha)).toEqual({ cclasstrib: null, cind_op: null });
    const outra = { cclasstrib: "000001", cind_op: "100301" };
    expect(await colunasIbsCbs(banco(), nota, "LUCRO_REAL", outra)).toEqual(outra);
  });
  it("guarda no serviço só quando falta lá, sem trocar o que já existe nem outro código", async () => {
    await guardarIbsCbsNoServico(banco(), "e", "s", "010601", escolha);
    expect(updates).toEqual([{ tabela: "servico", valores: escolha }]);
    updates = [];
    await guardarIbsCbsNoServico(banco(), "e", "s", "170101", escolha);
    tabelas.servico = [servico({ cclasstrib: "200052" })];
    await guardarIbsCbsNoServico(banco(), "e", "s", "010601", escolha);
    tabelas.servico = [servico({ cclasstrib: "000001", cind_op: "100301" })];
    await guardarIbsCbsNoServico(banco(), "e", "s", "010601", escolha);
    expect(updates).toEqual([]);
  });
  it("lê o formulário; sem o quadro na tela, null", () => {
    const f = new FormData();
    expect(ibsCbsDoFormulario(f)).toBeNull();
    f.set("ibscbs_cclasstrib", "000001");
    f.set("ibscbs_cind_op", "xx");
    f.set("ibscbs_servico_id", "s");
    expect(ibsCbsDoFormulario(f)).toEqual({ cclasstrib: "000001", cind_op: null, guardarEm: null });
    f.set("ibscbs_guardar", "on");
    expect(ibsCbsDoFormulario(f)?.guardarEm).toBe("s");
  });
});
