"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { arquivarServicos } from "../cadastros/actions";

/** Uma linha da lista de serviços, já formatada no servidor. */
export type LinhaServico = {
  id: string;
  titulo: string;
  descricao: string;
  codigo: string;
  valor: string | null;
  origem: string;
  origemTexto: string;
  editar: string;
};

type Aviso = { ok: boolean; texto: string; desfazer?: string[] };

/**
 * Lista de serviços com caixas para arquivar (ou reativar) vários de uma vez e botão em cada linha (pedido do José,
 * 26/12/2026). Arquivar não apaga nada e tem Desfazer, por isso não pede confirmação.
 */
export function ListaServicos({ empresaId, linhas, arquivados, pode, vazio }: { empresaId: string; linhas: LinhaServico[]; arquivados: boolean; pode: boolean; vazio: string }) {
  const [escolhidos, setEscolhidos] = useState<ReadonlySet<string>>(new Set());
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [pendente, iniciar] = useTransition();
  // só valem os que estão na tela: depois de uma nova procura, o que saiu da lista não vai junto escondido
  const marcados = linhas.filter((l) => escolhidos.has(l.id)).map((l) => l.id);
  const todos = linhas.length > 0 && marcados.length === linhas.length;
  const verbo = arquivados ? "Reativar" : "Arquivar";

  const marcar = (id: string, sim: boolean) => {
    const novo = new Set(marcados);
    if (sim) novo.add(id);
    else novo.delete(id);
    setEscolhidos(novo);
  };

  const mudar = (ids: string[], ativo: boolean, desfazendo = false) => {
    setAviso(null);
    iniciar(async () => {
      let r;
      try {
        r = await arquivarServicos(empresaId, ids, ativo);
      } catch {
        r = { erro: "Não foi possível concluir. Atualize a página e tente de novo." };
      }
      if (r.erro) return setAviso({ ok: false, texto: r.erro });
      setEscolhidos((antes) => new Set([...antes].filter((id) => !ids.includes(id))));
      setAviso({ ok: true, texto: r.mensagem ?? "", desfazer: desfazendo ? undefined : ids });
    });
  };

  return (
    <>
      {pode && linhas.length > 0 && (
        <div className="barra-marcados">
          <span className="suave" aria-live="polite">
            {marcados.length === 0 ? `Marque os serviços que quer ${verbo.toLowerCase()}.` : marcados.length === 1 ? "1 serviço marcado" : `${marcados.length} serviços marcados`}
          </span>
          {marcados.length > 0 && <button type="button" className="link" disabled={pendente} onClick={() => setEscolhidos(new Set())}>Desmarcar</button>}
          <button type="button" className="dir" disabled={pendente || marcados.length === 0} onClick={() => mudar(marcados, arquivados)}>
            {pendente ? "Salvando…" : marcados.length === 0 ? `${verbo} marcados` : `${verbo} ${marcados.length} ${marcados.length === 1 ? "serviço" : "serviços"}`}
          </button>
        </div>
      )}
      {aviso && (
        <div className={`msg aviso-lista ${aviso.ok ? "ok" : "erro"}`} role="status">
          {aviso.texto}
          {aviso.desfazer && <> <button type="button" className="link" disabled={pendente} onClick={() => mudar(aviso.desfazer!, arquivados ? false : true, true)}>Desfazer</button></>}
        </div>
      )}
      <div className="tabela sem-borda">
        <table>
          <thead>
            <tr>
              {pode && (
                <th style={{ width: 36 }}>
                  {linhas.length > 0 && (
                    <input type="checkbox" aria-label="Marcar todos" title="Marcar todos" disabled={pendente} checked={todos}
                      ref={(el) => { if (el) el.indeterminate = marcados.length > 0 && !todos; }}
                      onChange={(e) => setEscolhidos(new Set(e.target.checked ? linhas.map((l) => l.id) : []))} />
                  )}
                </th>
              )}
              <th>Serviço</th><th>Código</th><th className="num">Valor sugerido</th><th>Origem</th><th><span className="so-leitor">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 && <tr><td colSpan={pode ? 6 : 5} className="suave">{vazio}</td></tr>}
            {linhas.map((x) => (
              <tr key={x.id}>
                {pode && <td><input type="checkbox" checked={escolhidos.has(x.id)} disabled={pendente} aria-label={`Marcar ${x.titulo}`} onChange={(e) => marcar(x.id, e.target.checked)} /></td>}
                <td>
                  <Link href={x.editar} scroll={false} className="nome-link">{x.titulo}</Link>
                  {x.descricao && <span className="suave">{x.descricao}</span>}
                </td>
                <td className="nowrap"><span className="codigo">{x.codigo}</span></td>
                <td className="num">{x.valor ?? <span className="suave">—</span>}</td>
                <td><span className={`etiqueta ${x.origem}`}>{x.origemTexto}</span></td>
                <td className="num">
                  <span className="acoes" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                    <Link className="botao mini secundario" href={x.editar} scroll={false}>Editar</Link>
                    {pode && <button type="button" className="mini secundario" disabled={pendente} aria-label={`${verbo} ${x.titulo}`} onClick={() => mudar([x.id], arquivados)}>{verbo}</button>}
                    {!arquivados && <Link className="botao mini" href={`/notas/nova?servico=${x.id}`}>Emitir</Link>}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
