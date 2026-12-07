import { describe, expect, it } from "vitest";
import { MANUAL_HTML, SECOES, SUMARIO } from "@/app/(app)/ajuda/conteudo";
import { NOVIDADES } from "@/lib/novidades/lista";

describe("ajuda: manual passo a passo", () => {
  it("ids das seções únicos e no sumário", () => {
    const ids = SECOES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SUMARIO.map((s) => s.id)).toEqual(ids);
    for (const id of ids) expect(MANUAL_HTML).toContain(`<h2 id="${id}">`);
  });

  it("Dúvidas comuns fica no fim", () => {
    expect(SECOES.at(-1)!.titulo).toBe("Dúvidas comuns");
  });

  // Pedido do José (07/12/2026): toda funcionalidade nova entra no ar com o passo a passo na Ajuda.
  it("toda novidade aponta para um passo a passo que existe", () => {
    const ids = new Set(SECOES.map((s) => s.id));
    for (const n of NOVIDADES) expect(ids.has(n.ajuda), `novidade ${n.id} sem passo a passo na Ajuda (campo ajuda: ${n.ajuda})`).toBe(true);
  });

  it("cada seção tem passos numerados ou explicação", () => {
    for (const s of SECOES) expect(s.html.length, s.id).toBeGreaterThan(100);
  });
});
