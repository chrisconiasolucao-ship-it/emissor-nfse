import { describe, expect, it } from "vitest";
import { catalogo } from "@/lib/catalogo";
import { faltaNoServico, mostraAvisoSimples, pendenciasSimples, type ServicoSimples } from "@/lib/empresa/simples2027";
import { resolverIbsCbs } from "@/lib/nfse/ibscbs";

const sv = (x: Partial<ServicoSimples> = {}): ServicoSimples => ({
  id: "s", empresa_id: "e", nome: null, descricao: "Honorários", codigo_tributacao_nacional: "010601", codigo_nbs: "115071000", cclasstrib: null, cind_op: null, cativ_sn: null, ...x,
});

describe("Simples 2027: o que falta no cadastro", () => {
  it("aviso só a partir de 04/01/2027", () => {
    expect(["2026-12-31", "2027-01-03", "2027-01-04", "2027-02-01"].map(mostraAvisoSimples)).toEqual([false, false, true, true]);
  });
  it("código + NBS com uma opção só na tabela oficial: nada a preencher", () => {
    expect(faltaNoServico(sv())).toBeNull();
  });
  it("sem NBS e sem classificação: pede a NBS; com os dois códigos à mão, não falta nada", () => {
    expect(faltaNoServico(sv({ codigo_nbs: null }))).toBe("nbs");
    expect(faltaNoServico(sv({ codigo_nbs: " " }))).toBe("nbs");
    expect(faltaNoServico(sv({ codigo_nbs: null, cclasstrib: "000001" }))).toBe("indicador");
    expect(faltaNoServico(sv({ codigo_nbs: null, cclasstrib: "000001", cind_op: "100301" }))).toBeNull();
  });
  it("classificação única com vários indicadores (psicologia) e classificação ambígua (limpeza)", () => {
    expect(faltaNoServico(sv({ codigo_tributacao_nacional: "041601", codigo_nbs: "123019800" }))).toBe("indicador");
    expect(faltaNoServico(sv({ codigo_tributacao_nacional: "071002", codigo_nbs: "118031000" }))).toBe("classificacao");
  });
  it("mesma resposta do envio da nota em toda a correlação oficial", () => {
    const cst = Object.fromEntries(catalogo.rtcCclasstrib.map(([c, s]) => [c, s]));
    const pares = new Map<string, { item: string; nbs: string; corr: { indOp: string; cClassTrib: string }[] }>();
    for (const [item, nbs, indOp, cClassTrib] of catalogo.rtcCorrelacao) {
      const p = pares.get(`${item}|${nbs}`) ?? { item, nbs, corr: [] };
      p.corr.push({ indOp, cClassTrib });
      pares.set(`${item}|${nbs}`, p);
    }
    for (const { item, nbs, corr } of pares.values()) {
      if (item.length !== 4) continue;
      let envia = true;
      try { resolverIbsCbs("completo", { opSimpNac: 3, regimeIbsCbsSn: 1, cAtvSnEmpresa: "07", correlacao: corr, cstDoCclasstrib: cst }); } catch { envia = false; }
      expect(faltaNoServico(sv({ codigo_tributacao_nacional: `${item}00`, codigo_nbs: nbs })) === null, `${item} ${nbs}`).toBe(envia);
    }
  });
  it("atividade: vale a da empresa ou a de todos os serviços; sem serviço, pede a da empresa", () => {
    const p = (cativ: string | null, s: ServicoSimples[]) => pendenciasSimples([{ id: "e", cativ_sn: cativ }], s).get("e");
    expect(p("07", [sv()])).toBeUndefined();
    expect(p(null, [sv()])).toEqual({ faltaAtividade: true, servicos: [] });
    expect(p(null, [sv({ cativ_sn: "09" })])).toBeUndefined();
    expect(p(null, [sv({ cativ_sn: "09" }), sv({ id: "s2" })])?.faltaAtividade).toBe(true);
    expect(p(null, [])?.faltaAtividade).toBe(true);
    expect(p("07", [])).toBeUndefined();
  });
});
