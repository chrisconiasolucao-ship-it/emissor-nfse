"use client";

import { useEffect, useRef, useState } from "react";

/** Caixas marcáveis (não desativadas) com este nome dentro do mesmo formulário. */
function caixas(form: HTMLFormElement | null | undefined, nome: string): HTMLInputElement[] {
  return form ? [...form.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${nome}"]:not(:disabled)`)] : [];
}

/** Caixas que aparecem na tela: linhas escondidas por uma pesquisa (atributo hidden) ficam de fora. */
const visiveis = (cx: HTMLInputElement[]) => cx.filter((c) => !c.closest("[hidden]"));

/** Caixa do cabeçalho da tabela que marca ou desmarca todas as linhas que aparecem (as escondidas pela pesquisa ficam como estão). */
export function MarcarTodas({ nome, rotulo = "Marcar todas" }: { nome: string; rotulo?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const atualizar = () => {
      const cx = visiveis(caixas(form, nome));
      const marcadas = cx.filter((c) => c.checked).length;
      if (!ref.current) return;
      ref.current.checked = cx.length > 0 && marcadas === cx.length;
      ref.current.indeterminate = marcadas > 0 && marcadas < cx.length;
    };
    atualizar();
    form.addEventListener("change", atualizar);
    return () => form.removeEventListener("change", atualizar);
  }, [nome]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={rotulo}
      title={rotulo}
      onChange={(e) => {
        for (const c of visiveis(caixas(e.currentTarget.form, nome))) c.checked = e.currentTarget.checked;
        e.currentTarget.form?.dispatchEvent(new Event("change", { bubbles: true }));
      }}
    />
  );
}

/**
 * Rodapé de uma lista marcável: mostra quantas estão marcadas e o botão. Com `confirmar`, o primeiro clique
 * só pede confirmação (ex.: emitir na Receita); o envio de verdade é o segundo botão.
 */
/** Textos com {n} no lugar da quantidade; "um" é o texto para uma só (funções não passam do servidor para cá). */
type Texto = { um: string; varios: string };
const montar = (t: Texto, n: number) => (n === 1 ? t.um : t.varios).replace("{n}", String(n));

export function BarraLote({ nome, total, botao: textoBotao, confirmar: textoConfirmar }: { nome: string; total: number; botao: Texto; confirmar?: Texto }) {
  const botao = (n: number) => montar(textoBotao, n);
  const confirmar = textoConfirmar ? (n: number) => montar(textoConfirmar, n) : undefined;
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  const [pedindo, setPedindo] = useState(false);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const contar = () => { setN(caixas(form, nome).filter((c) => c.checked).length); setPedindo(false); };
    contar();
    form.addEventListener("change", contar);
    return () => form.removeEventListener("change", contar);
  }, [nome]);
  return (
    <div ref={ref} className="acoes largo" style={{ justifyContent: "space-between" }}>
      <span className="suave">{n} de {total} marcada{total === 1 ? "" : "s"}</span>
      {confirmar && pedindo ? (
        <span className="acoes">
          <span className="msg alerta">{confirmar(n)}</span>
          <button type="submit" name="confirmado" value="sim">Sim, emitir</button>
          <button type="button" className="secundario" onClick={() => setPedindo(false)}>Voltar</button>
        </span>
      ) : confirmar ? (
        <button type="button" disabled={n === 0} onClick={() => setPedindo(true)}>{botao(n)}</button>
      ) : (
        <button type="submit" disabled={n === 0}>{botao(n)}</button>
      )}
    </div>
  );
}
