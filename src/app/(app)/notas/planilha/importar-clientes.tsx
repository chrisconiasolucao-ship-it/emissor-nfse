"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { conferirPlanilhaClientes, importarPlanilhaClientes, type Conferencia } from "./actions";

type Servico = { id: string; titulo: string; descricao: string; valorPadrao: string | null };

const doc = (d: string) =>
  d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
const reais = (v: string) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Passo 1 da tela Importar planilha de clientes: envia a planilha, mostra quem já é cliente e quem é novo,
 * deixa escolher o serviço (um para todas e, se quiser, outro por linha) e importa como rascunhos.
 */
export function ImportarClientes({ empresaId, servicos, competencia }: { empresaId: string; servicos: Servico[]; competencia: string }) {
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [conf, setConf] = useState<Conferencia | null>(null);
  const [resultado, setResultado] = useState<{ ok?: boolean; erro?: string; mensagem?: string; erros?: { linha: number; campo: string; mensagem: string }[] } | null>(null);
  const [pendente, iniciar] = useTransition();
  const [geral, setGeral] = useState(servicos.length === 1 ? servicos[0]!.id : "");
  const [porLinha, setPorLinha] = useState<Record<number, string>>({});
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const servicoGeral = servicos.find((s) => s.id === geral);

  const linhas = useMemo(() => conf?.linhas ?? [], [conf]);
  const novos = linhas.filter((l) => !l.cadastrado).length;
  const total = linhas.filter((l) => marcadas.has(l.linha)).reduce((a, l) => {
    const s = servicos.find((x) => x.id === (porLinha[l.linha] || geral));
    return a + Number(l.valor ?? s?.valorPadrao ?? 0);
  }, 0);

  const conferir = () => {
    if (!form.current) return;
    const fd = new FormData(form.current);
    setResultado(null);
    iniciar(async () => {
      const r = await conferirPlanilhaClientes(fd);
      setConf(r);
      setPorLinha({});
      setMarcadas(new Set((r.linhas ?? []).filter((l) => !l.jaTemNota).map((l) => l.linha)));
    });
  };

  const importar = () => {
    if (!form.current) return;
    const fd = new FormData(form.current);
    iniciar(async () => {
      const r = await importarPlanilhaClientes(fd);
      setResultado(r);
      if (r.ok) {
        setConf(null);
        form.current?.reset();
        router.replace(`/notas/planilha?para=${r.competencia ?? competencia}`, { scroll: false });
        router.refresh();
      }
    });
  };

  return (
    <form ref={form} onSubmit={(e) => e.preventDefault()} className="grade">
      <input type="hidden" name="empresa_id" value={empresaId} />
      <label>Planilha (.xlsx ou .csv)
        <input name="arquivo" type="file" accept=".xlsx,.csv" required onChange={() => { setConf(null); setResultado(null); }} />
      </label>
      <label>Competência (mês do serviço)
        <input name="competencia" type="month" defaultValue={competencia} required onChange={() => conf && conferir()} />
      </label>
      <div className="acoes largo">
        <button type="button" className={conf ? "secundario" : undefined} disabled={pendente} onClick={conferir}>{pendente && !conf ? "Lendo…" : conf ? "Ler de novo" : "Ler planilha"}</button>
        <a className="botao secundario" href="/api/modelo-planilha?tipo=clientes">Baixar modelo</a>
      </div>

      {conf?.erro && <div className="msg erro largo">{conf.erro}</div>}
      {conf?.erros && conf.erros.length > 0 && (
        <div className="msg alerta largo">
          {conf.erros.length === 1 ? "1 linha tem problema e" : `${conf.erros.length} problemas em linhas que`} não vai entrar. Corrija na planilha e clique em Ler de novo, ou siga sem elas:
          <ul style={{ margin: "6px 0 0" }}>{conf.erros.slice(0, 30).map((e, i) => <li key={i}>Linha {e.linha}, {e.campo}: {e.mensagem}</li>)}</ul>
        </div>
      )}

      {linhas.length > 0 && (
        <>
          <div className="largo cartao" style={{ margin: 0 }}>
            <div className="grade">
              <label>Serviço para todas
                <select name="servico_geral" value={geral} onChange={(e) => setGeral(e.target.value)} required>
                  <option value="">Escolha o serviço</option>
                  {servicos.map((s) => <option key={s.id} value={s.id}>{s.titulo}{s.valorPadrao ? ` · ${reais(s.valorPadrao)}` : ""}</option>)}
                </select>
              </label>
              <label>Descrição da nota (opcional)
                <textarea name="descricao_geral" maxLength={2000} placeholder={servicoGeral ? servicoGeral.descricao : "Vazio usa a descrição do serviço"} rows={2} />
              </label>
            </div>
            {servicos.length === 0 && <p className="msg alerta" style={{ margin: "8px 0 0" }}>Esta empresa não tem serviço cadastrado. Cadastre em <a href="/servicos">Serviços</a> (ex.: Mensalidade) e volte aqui.</p>}
            <p className="suave" style={{ margin: "8px 0 0" }}>
              {linhas.length} cliente{linhas.length === 1 ? "" : "s"} na planilha: {linhas.length - novos} já cadastrado{linhas.length - novos === 1 ? "" : "s"} e {novos} novo{novos === 1 ? "" : "s"} (cadastrado{novos === 1 ? "" : "s"} pelo CPF/CNPJ ao importar).
              {" "}Se uma linha não tem valor, vale o valor padrão do serviço. A descrição que vier na planilha vale só para aquela linha.
            </p>
            {conf?.repetidos && conf.repetidos.length > 0 && <p className="msg alerta" style={{ margin: "8px 0 0" }}>CPF/CNPJ repetido na planilha: {conf.repetidos.join(", ")}. Confira se é mesmo mais de uma nota para a mesma pessoa.</p>}
          </div>

          <div className="tabela largo">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <input type="checkbox" aria-label="Marcar todas" checked={marcadas.size === linhas.length} onChange={(e) => setMarcadas(e.target.checked ? new Set(linhas.map((l) => l.linha)) : new Set())} />
                  </th>
                  <th>Cliente</th>
                  <th>CPF/CNPJ</th>
                  <th>Serviço</th>
                  <th className="num">Valor</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => {
                  const sid = porLinha[l.linha] || geral;
                  const s = servicos.find((x) => x.id === sid);
                  const valor = l.valor ?? s?.valorPadrao ?? null;
                  return (
                    <tr key={l.linha} className={valor || !sid ? undefined : "com-erro"}>
                      <td><input type="checkbox" name="incluir" value={l.linha} checked={marcadas.has(l.linha)} aria-label={`Importar ${l.nome}`} onChange={(e) => {
                        const m = new Set(marcadas);
                        if (e.target.checked) m.add(l.linha); else m.delete(l.linha);
                        setMarcadas(m);
                      }} /></td>
                      <td>
                        <strong>{l.nome}</strong>{" "}
                        {l.cadastrado ? <span className="etiqueta">já cadastrado</span> : <span className="etiqueta adn">novo</span>}
                        {l.nomeCadastrado && l.nomeCadastrado.toUpperCase() !== l.nome.toUpperCase() && <span className="suave" style={{ display: "block" }}>no cadastro: {l.nomeCadastrado}</span>}
                        {l.email && <span className="suave" style={{ display: "block" }}>{l.email}</span>}
                        {l.descricao && <span className="suave" style={{ display: "block" }}>descrição: {l.descricao}</span>}
                        {l.jaTemNota && <span className="suave" style={{ display: "block", color: "var(--erro)" }}>já tem nota deste valor no mês</span>}
                      </td>
                      <td className="nowrap">{doc(l.documento)}</td>
                      <td>
                        <select name={`servico_${l.linha}`} value={porLinha[l.linha] ?? ""} onChange={(e) => setPorLinha({ ...porLinha, [l.linha]: e.target.value })} aria-label={`Serviço de ${l.nome}`}>
                          <option value="">{servicoGeral ? `O de todas (${servicoGeral.titulo.slice(0, 40)})` : "O de todas"}</option>
                          {servicos.map((x) => <option key={x.id} value={x.id}>{x.titulo}</option>)}
                        </select>
                      </td>
                      <td className="num">{valor ? <b>{reais(valor)}</b> : <span className="suave" style={{ color: "var(--erro)" }}>sem valor</span>}{!l.valor && valor && <span className="suave" style={{ display: "block" }}>do serviço</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="acoes largo" style={{ justifyContent: "space-between" }}>
            <span className="suave">{marcadas.size} de {linhas.length} marcada{linhas.length === 1 ? "" : "s"} · total {reais(String(total))}</span>
            <button type="button" disabled={pendente || marcadas.size === 0 || !geral && linhas.some((l) => marcadas.has(l.linha) && !porLinha[l.linha])} onClick={importar}>
              {pendente ? "Importando…" : `Importar ${marcadas.size} nota${marcadas.size === 1 ? "" : "s"} como rascunho`}
            </button>
          </div>
        </>
      )}

      {resultado?.erro && <div className="msg erro largo">{resultado.erro}</div>}
      {resultado?.erros && resultado.erros.length > 0 && (
        <ul className="msg erro largo">{resultado.erros.slice(0, 30).map((e, i) => <li key={i}>Linha {e.linha}, {e.campo}: {e.mensagem}</li>)}</ul>
      )}
      {resultado?.ok && resultado.mensagem && <div className="msg ok largo">{resultado.mensagem}</div>}
    </form>
  );
}
