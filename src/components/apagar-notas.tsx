"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState, useTransition } from "react";
import { apagarNotas } from "@/app/(app)/notas/actions";

export type NotaApagavel = { id: string; empresaId: string };

type Selecao = {
  apagaveis: NotaApagavel[];
  marcadas: string[];
  pendente: boolean;
  marcar: (ids: string[], sim: boolean) => void;
  apagar: (ids: string[]) => void;
};
const Contexto = createContext<Selecao | null>(null);
const useSelecao = () => {
  const s = useContext(Contexto);
  if (!s) throw new Error("fora de ApagarNotas");
  return s;
};

/**
 * Apagar rascunhos e notas rejeitadas, uma a uma ou várias marcadas (pedido do José, 29/12/2026). Apagar não tem
 * volta, por isso pede confirmação. Envolve a tabela, que continua montada no servidor.
 */
export function ApagarNotas({ apagaveis, voltar, children }: { apagaveis: NotaApagavel[]; /** para onde ir depois de apagar (tela da nota) */ voltar?: string; children: React.ReactNode }) {
  const router = useRouter();
  const [escolhidas, setEscolhidas] = useState<ReadonlySet<string>>(new Set());
  const [confirmando, setConfirmando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pendente, iniciar] = useTransition();
  // só valem as que estão na tela: a que saiu com um filtro não vai junto escondida
  const marcadas = apagaveis.filter((n) => escolhidas.has(n.id)).map((n) => n.id);
  const n = marcadas.length;
  const notas = n === 1 ? "1 nota" : `${n} notas`;

  const marcar = (ids: string[], sim: boolean) => {
    const novo = new Set(marcadas);
    for (const id of ids) if (sim) novo.add(id); else novo.delete(id);
    setConfirmando(false);
    setEscolhidas(novo);
  };
  const apagar = (ids: string[]) => {
    setAviso(null);
    iniciar(async () => {
      let r;
      try {
        r = await apagarNotas(apagaveis.filter((x) => ids.includes(x.id)));
      } catch {
        r = { erro: "Não foi possível apagar. Atualize a página e tente de novo." };
      }
      setConfirmando(false);
      if (r.ok && voltar) return router.push(voltar);
      setAviso({ ok: Boolean(r.ok), texto: r.erro ?? r.mensagem ?? "" });
    });
  };

  return (
    <Contexto value={{ apagaveis, marcadas, pendente, marcar, apagar }}>
      {n > 0 && (
        <div className="barra-marcados solta">
          <span aria-live="polite">{confirmando ? <><b>Apagar {notas}?</b> Não dá para desfazer.</> : `${notas} ${n === 1 ? "marcada" : "marcadas"}`}</span>
          <span className="acoes dir">
            {confirmando
              ? <>
                <button type="button" className="mini secundario" disabled={pendente} onClick={() => setConfirmando(false)}>Não</button>
                <button type="button" className="mini perigo" disabled={pendente} onClick={() => apagar(marcadas)}>{pendente ? "Apagando…" : "Sim, apagar"}</button>
              </>
              : <>
                <button type="button" className="mini secundario" disabled={pendente} onClick={() => setEscolhidas(new Set())}>Desmarcar</button>
                <button type="button" className="mini perigo" disabled={pendente} onClick={() => setConfirmando(true)}>Apagar {notas}</button>
              </>}
          </span>
        </div>
      )}
      {aviso && <div className={`msg ${aviso.ok ? "ok" : "erro"}`} role="status">{aviso.texto}</div>}
      {children}
    </Contexto>
  );
}

/** Caixa da linha; nota que não pode ser apagada fica sem caixa. */
export function CaixaNota({ id, nome }: { id: string; nome: string }) {
  const s = useSelecao();
  if (!s.apagaveis.some((n) => n.id === id)) return null;
  return <input type="checkbox" aria-label={`Marcar a nota de ${nome} para apagar`} disabled={s.pendente} checked={s.marcadas.includes(id)} onChange={(e) => s.marcar([id], e.target.checked)} />;
}

/** Caixa do cabeçalho: marca todas as que podem ser apagadas. */
export function CaixaTodas() {
  const s = useSelecao();
  const todas = s.marcadas.length === s.apagaveis.length;
  const rotulo = "Marcar todos os rascunhos e notas rejeitadas";
  return (
    <input type="checkbox" aria-label={rotulo} title={rotulo} disabled={s.pendente} checked={todas}
      ref={(el) => { if (el) el.indeterminate = s.marcadas.length > 0 && !todas; }}
      onChange={(e) => s.marcar(s.apagaveis.map((n) => n.id), e.target.checked)} />
  );
}

/** Botão Apagar de uma nota só, com a confirmação no mesmo lugar. */
export function BotaoApagar({ id, nome, rotulo = "Apagar", mini = true }: { id: string; nome: string; rotulo?: string; mini?: boolean }) {
  const s = useSelecao();
  const [confirmando, setConfirmando] = useState(false);
  if (!s.apagaveis.some((n) => n.id === id)) return null;
  const c = mini ? "mini " : "";
  if (!confirmando) return <button type="button" className={`${c}perigo`} disabled={s.pendente} aria-label={`${rotulo}: ${nome}`} onClick={() => setConfirmando(true)}>{rotulo}</button>;
  return (
    <span role="group" aria-label={`Apagar a nota de ${nome}? Não dá para desfazer.`}>
      <span title="Não dá para desfazer">Apagar? </span>
      <button type="button" className={`${c}perigo`} disabled={s.pendente} onClick={() => s.apagar([id])}>{s.pendente ? "Apagando…" : "Sim"}</button>{" "}
      <button type="button" className={`${c}secundario`} autoFocus disabled={s.pendente} onClick={() => setConfirmando(false)}>Não</button>
    </span>
  );
}
