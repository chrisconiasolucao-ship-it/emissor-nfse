"use client";

import { useEffect, useRef, useState } from "react";
import { opcoesIbsCbs, type OpcoesIbsCbs, type Opcao } from "@/app/(app)/notas/catalogo-actions";
import { sugerirIbsCbs, unico } from "@/lib/nfse/ibscbs-sugestao";

const rotulo = (o: Opcao) => `${o.codigo} — ${o.descricao.length > 110 ? `${o.descricao.slice(0, 110)}…` : o.descricao}`;

/** Serviço cadastrado, com o que ele tem de IBS/CBS (vazio = falta no cadastro). */
export type ServicoIbsCbs = { id: string; codigo: string; nbs: string | null; cclasstrib: string | null; cindOp: string | null };
export type IbsCbsDaNota = { valores: { cclasstrib: string | null; cindOp: string | null }; /** serviço a completar com o que for escolhido aqui */ servico?: ServicoIbsCbs | null };

/**
 * Quadro IBS e CBS da nota (pedido do José, 29/12/2026): vem preenchido com o cadastro do serviço ou com a tabela
 * oficial; o que faltar é escolhido aqui, sem voltar ao serviço. Os valores vão nos campos ocultos ibscbs_*.
 */
export function CamposIbsCbsNota({ codigo, nbs, dados }: { codigo: string; nbs: string; dados: IbsCbsDaNota }) {
  const [op, setOp] = useState<OpcoesIbsCbs | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [cc, setCc] = useState(dados.valores.cclasstrib?.trim() ?? "");
  const [io, setIo] = useState(dados.valores.cindOp?.trim() ?? "");
  const pedido = useRef(0);

  useEffect(() => {
    const n = ++pedido.current;
    void opcoesIbsCbs(codigo, nbs).then((r) => { if (n === pedido.current) { setOp(r); setFalhou(false); } }, () => { if (n === pedido.current) setFalhou(true); });
  }, [codigo, nbs]);

  const corr = op?.correlacao ?? [];
  const indicadoresDe = (c: string) => corr.filter((x) => !c || x.cClassTrib === c).map((x) => x.indOp);
  const ccEfetivo = cc || sugerirIbsCbs(corr).cClassTrib || "";
  const indicadores = indicadoresDe(ccEfetivo);
  const ioEfetivo = io || (ccEfetivo ? unico(indicadores) : null) || "";
  const ccOpcoes = (op?.cclasstrib ?? []).filter((o) => !corr.length || corr.some((c) => c.cClassTrib === o.codigo) || o.codigo === ccEfetivo);
  const ioOpcoes = (op?.indop ?? []).filter((o) => !indicadores.length || indicadores.includes(o.codigo) || o.codigo === ioEfetivo);

  function mudarClassificacao(novo: string) {
    setCc(novo);
    const aceitos = indicadoresDe(novo);
    if (io && aceitos.length && !aceitos.includes(io)) setIo("");
  }

  const sv = dados.servico;
  const falta = [!ccEfetivo && "a classificação tributária", !ioEfetivo && "o indicador da operação"].filter(Boolean).join(" e ");
  const podeGuardar = Boolean(sv && sv.codigo === codigo && ccEfetivo && ioEfetivo && ((io && !sv.cindOp) || (cc && !sv.cclasstrib)));

  return (
    <fieldset className="largo grade bloco-obra">
      <legend>IBS e CBS</legend>
      <input type="hidden" name="ibscbs_cclasstrib" value={ccEfetivo} />
      <input type="hidden" name="ibscbs_cind_op" value={ioEfetivo} />
      {sv && <input type="hidden" name="ibscbs_servico_id" value={sv.id} />}
      <label className="largo">Classificação tributária (cClassTrib)
        <select value={ccEfetivo} onChange={(e) => mudarClassificacao(e.target.value)} disabled={!op}>
          <option value="">{op || falhou ? "Escolha…" : "Carregando…"}</option>
          {ccOpcoes.map((o) => <option key={o.codigo} value={o.codigo}>{rotulo(o)}</option>)}
        </select>
      </label>
      <label className="largo">Indicador da operação (cIndOp)
        <select value={ioEfetivo} onChange={(e) => setIo(e.target.value)} disabled={!op}>
          <option value="">{op || falhou ? "Escolha…" : "Carregando…"}</option>
          {ioOpcoes.map((o) => <option key={o.codigo} value={o.codigo}>{rotulo(o)}</option>)}
        </select>
      </label>
      {podeGuardar && <label className="largo">Guardar esta escolha no cadastro do serviço<input name="ibscbs_guardar" type="checkbox" defaultChecked /></label>}
      {falhou && <p className="aviso-campo largo" role="status" style={{ margin: 0 }}>As listas do IBS e CBS não carregaram. Atualize a página.</p>}
      {op && !podeGuardar && <p className={`${falta ? "aviso-campo" : "suave"} largo`} role="status" style={{ margin: 0 }}>
        {falta ? `Falta escolher ${falta}. Sem isso a nota não é emitida.` : "Vem do cadastro do serviço ou da tabela da Receita. Se mudar aqui, vale para esta nota."}
      </p>}
    </fieldset>
  );
}

/**
 * O mesmo quadro nas janelas em que o serviço é escolhido numa lista (Editar do Repetir mês e Agendar notas):
 * acompanha o campo servico_id do formulário. "manter" = o serviço que a nota já tem.
 */
export function IbsCbsDoServicoEscolhido({ atual, servicos }: { atual: { codigo: string; nbs: string; dados: IbsCbsDaNota } | null; servicos: ServicoIbsCbs[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [escolhido, setEscolhido] = useState("manter");
  useEffect(() => {
    const form = ref.current?.closest("form");
    const aoMudar = (e: Event) => { if (e.target instanceof HTMLSelectElement && e.target.name === "servico_id") setEscolhido(e.target.value); };
    form?.addEventListener("change", aoMudar);
    return () => form?.removeEventListener("change", aoMudar);
  }, []);
  const sv = servicos.find((s) => s.id === escolhido);
  const mostrar = sv ? { codigo: sv.codigo, nbs: sv.nbs ?? "", dados: { valores: sv, servico: sv } } : escolhido === "manter" ? atual : null;
  return <div ref={ref} className="largo" hidden={!mostrar}>{mostrar && <CamposIbsCbsNota key={escolhido} {...mostrar} />}</div>;
}
