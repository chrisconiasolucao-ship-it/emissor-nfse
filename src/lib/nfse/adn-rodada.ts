import type { DocumentoAdn, PaginaAdn } from "./adn-client";

/** O que aconteceu com um documento do ADN ao guardar. competencia = AAAA-MM-01 quando a nota foi lida. */
export type Guardado = { resultado: "novo" | "repetido" | "ignorado"; competencia?: string | null; tomadorNovo?: boolean; servicoNovo?: boolean };

export type Rodada = {
  novos: number;
  repetidos: number;
  cadastros: { tomadores: number; servicos: number };
  /** Último NSU guardado no cursor (de onde a próxima rodada continua). */
  ultimoNsu: bigint;
  /** Competência da nota mais recente que passou nesta rodada (as notas vêm em ordem de chegada no ADN). */
  competencia: string | null;
  /** true = chegou ao fim da fila do ADN; false = parou pelo tempo e a próxima rodada continua de onde parou. */
  fim: boolean;
};

/**
 * Uma rodada da busca no ADN para uma empresa, com prazo. O cursor é salvo a cada página (e no ponto exato
 * em que parar, por tempo ou por erro), então se a função cair nada do que já veio é buscado de novo.
 * Antes de cada documento confere o relógio: perto do prazo, salva e devolve fim=false.
 */
export async function rodadaAdn(p: {
  desde: bigint;
  pagina: (nsu: bigint) => Promise<PaginaAdn>;
  guardar: (d: DocumentoAdn) => Promise<Guardado>;
  salvarCursor: (nsu: bigint) => Promise<void>;
  prazoMs: number;
  agora?: () => number;
}): Promise<Rodada> {
  const agora = p.agora ?? Date.now;
  const limite = agora() + p.prazoMs;
  const r: Rodada = { novos: 0, repetidos: 0, cadastros: { tomadores: 0, servicos: 0 }, ultimoNsu: p.desde, competencia: null, fim: false };
  let salvo = p.desde;
  const salvar = async () => {
    if (r.ultimoNsu !== salvo) {
      await p.salvarCursor(r.ultimoNsu);
      salvo = r.ultimoNsu;
    }
  };
  try {
    for (;;) {
      if (agora() >= limite) return r;
      const antes = r.ultimoNsu;
      const pg = await p.pagina(antes);
      for (const d of [...pg.documentos].sort((a, b) => (a.nsu < b.nsu ? -1 : a.nsu > b.nsu ? 1 : 0))) {
        if (d.nsu <= r.ultimoNsu) continue; // repetido de uma página anterior
        if (agora() >= limite) return r;
        const g = await p.guardar(d);
        if (g.resultado === "novo") r.novos++;
        else if (g.resultado === "repetido") r.repetidos++;
        if (g.tomadorNovo) r.cadastros.tomadores++;
        if (g.servicoNovo) r.cadastros.servicos++;
        if (g.competencia) r.competencia = g.competencia;
        r.ultimoNsu = d.nsu;
      }
      if (pg.ultimoNsu > r.ultimoNsu) r.ultimoNsu = pg.ultimoNsu;
      await salvar();
      // fim normal da fila, ou o ADN não andou (mesmo critério do AdnClient.todos)
      if (pg.fim || r.ultimoNsu <= antes) {
        r.fim = true;
        return r;
      }
    }
  } finally {
    // parou por tempo ou por erro no meio da página: guarda até o último documento que foi guardado
    await salvar().catch(() => {});
  }
}
