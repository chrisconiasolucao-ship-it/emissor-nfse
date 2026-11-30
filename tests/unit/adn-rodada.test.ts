import { describe, expect, it } from "vitest";
import type { DocumentoAdn, PaginaAdn } from "@/lib/nfse/adn-client";
import { rodadaAdn } from "@/lib/nfse/adn-rodada";

const doc = (nsu: number): DocumentoAdn => ({ nsu: BigInt(nsu), chaveAcesso: null, tipo: "NFSE", xml: `<x>${nsu}</x>` });
/** Fila falsa do ADN com `total` documentos, `porPagina` por página; competência = mês do NSU (1..12). */
const fila = (total: number, porPagina = 3) => async (nsu: bigint): Promise<PaginaAdn> => {
  const docs = [];
  for (let i = Number(nsu) + 1; i <= Math.min(total, Number(nsu) + porPagina); i++) docs.push(doc(i));
  return { documentos: docs, fim: docs.length === 0, ultimoNsu: docs.at(-1)?.nsu ?? nsu };
};
const comp = (d: DocumentoAdn) => `2026-${String(Number(d.nsu)).padStart(2, "0")}-01`;

describe("rodada da busca no ADN com prazo", () => {
  it("vai até o fim da fila, salva o cursor a cada página e conta as notas", async () => {
    const cursores: bigint[] = [];
    const r = await rodadaAdn({ desde: 0n, prazoMs: 60_000, pagina: fila(7), guardar: async (d) => ({ resultado: "novo", competencia: comp(d) }), salvarCursor: async (n) => { cursores.push(n); } });
    expect(r).toMatchObject({ novos: 7, fim: true, ultimoNsu: 7n, competencia: "2026-07-01" });
    expect(cursores).toEqual([3n, 6n, 7n]);
  });

  it("perto do prazo para no meio da página, salva onde parou e a próxima rodada continua sem perder nem repetir", async () => {
    let t = 0;
    const guardados: number[] = [];
    const cursores: bigint[] = [];
    const guardar = async (d: DocumentoAdn) => { t += 10; guardados.push(Number(d.nsu)); return { resultado: "novo" as const, competencia: comp(d) }; };
    const salvarCursor = async (n: bigint) => { cursores.push(n); };
    const r1 = await rodadaAdn({ desde: 0n, prazoMs: 45, pagina: fila(10), guardar, salvarCursor, agora: () => t });
    expect(r1.fim).toBe(false);
    expect(r1.novos).toBe(5);
    expect(r1.ultimoNsu).toBe(5n);
    expect(cursores.at(-1)).toBe(5n);
    t = 0;
    const r2 = await rodadaAdn({ desde: r1.ultimoNsu, prazoMs: 1_000, pagina: fila(10), guardar, salvarCursor, agora: () => t });
    expect(r2).toMatchObject({ fim: true, novos: 5, ultimoNsu: 10n, competencia: "2026-10-01" });
    expect(guardados).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("erro no meio da página: salva até o último documento guardado e repassa o erro", async () => {
    const cursores: bigint[] = [];
    const guardar = async (d: DocumentoAdn) => { if (d.nsu === 5n) throw new Error("Storage fora"); return { resultado: "novo" as const }; };
    await expect(rodadaAdn({ desde: 0n, prazoMs: 60_000, pagina: fila(9), guardar, salvarCursor: async (n) => { cursores.push(n); } })).rejects.toThrow("Storage fora");
    expect(cursores).toEqual([3n, 4n]);
  });

  it("repetidos e documentos que não são NFS-e avançam o cursor sem contar como novos", async () => {
    const r = await rodadaAdn({ desde: 0n, prazoMs: 60_000, pagina: fila(4), guardar: async (d) => ({ resultado: d.nsu % 2n ? "repetido" : "ignorado" }), salvarCursor: async () => {} });
    expect(r).toMatchObject({ novos: 0, repetidos: 2, ultimoNsu: 4n, fim: true });
  });

  it("fila vazia: fim sem salvar cursor", async () => {
    let salvou = false;
    const r = await rodadaAdn({ desde: 12n, prazoMs: 60_000, pagina: fila(12), guardar: async () => ({ resultado: "novo" }), salvarCursor: async () => { salvou = true; } });
    expect(r).toMatchObject({ fim: true, novos: 0, ultimoNsu: 12n });
    expect(salvou).toBe(false);
  });

  it("em paralelo guarda vários ao mesmo tempo e chega ao mesmo resultado", async () => {
    let aoMesmoTempo = 0;
    let maximo = 0;
    const cursores: bigint[] = [];
    const guardar = async (d: DocumentoAdn) => {
      aoMesmoTempo++;
      maximo = Math.max(maximo, aoMesmoTempo);
      await new Promise((ok) => setTimeout(ok, 5 - (Number(d.nsu) % 5))); // terminam fora de ordem
      aoMesmoTempo--;
      return { resultado: "novo" as const, competencia: comp(d) };
    };
    const r = await rodadaAdn({ desde: 0n, prazoMs: 60_000, pagina: fila(12, 10), guardar, salvarCursor: async (n) => { cursores.push(n); }, paralelo: 4 });
    expect(r).toMatchObject({ novos: 12, fim: true, ultimoNsu: 12n, competencia: "2026-12-01" });
    expect(maximo).toBe(4);
    expect(cursores).toEqual([10n, 12n]);
  });

  it("em paralelo, erro num documento: o cursor para antes dele mesmo que os seguintes tenham terminado", async () => {
    const cursores: bigint[] = [];
    const guardados: number[] = [];
    const guardar = async (d: DocumentoAdn) => {
      if (d.nsu === 6n) throw new Error("Storage fora");
      guardados.push(Number(d.nsu));
      return { resultado: "novo" as const };
    };
    await expect(rodadaAdn({ desde: 0n, prazoMs: 60_000, pagina: fila(10, 10), guardar, salvarCursor: async (n) => { cursores.push(n); }, paralelo: 4 })).rejects.toThrow("Storage fora");
    expect(cursores).toEqual([5n]); // 7 e 8 foram guardados, mas voltam na próxima busca (repetidos não duplicam)
    expect(guardados).toContain(7);
  });
});
