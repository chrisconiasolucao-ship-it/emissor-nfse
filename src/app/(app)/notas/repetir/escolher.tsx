"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MarcarTodas } from "@/components/marcar-notas";

/** Uma linha do passo 1, já formatada no servidor (só texto, para passar ao navegador). */
export type LinhaEscolher = {
  chave: string;
  tomadorNome: string;
  tomadorDocumento: string;
  servico: string;
  descricao: string;
  valor: number;
  valorTexto: string;
  origemSistema: boolean;
  origemTexto: string;
  jaRepetida: boolean;
  impedimento: string | null;
  bloqueada: boolean;
};

type Coluna = "tomador" | "servico" | "descricao" | "valor" | "origem";
const ROTULOS: Record<Coluna, string> = { tomador: "Tomador", servico: "Serviço", descricao: "Descrição", valor: "Valor", origem: "Origem" };

/** Sem acento e em minúsculas, para achar "JOSÉ" digitando "jose". */
export const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const comparar = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true }).compare;

/** A linha aparece na pesquisa? Procura no nome, CPF/CNPJ (com ou sem pontos), serviço, descrição e número da nota. */
export function confere(l: LinhaEscolher, termo: string): boolean {
  const t = normalizar(termo.trim());
  if (!t) return true;
  // só números (com ou sem pontos, traço e barra): procura no CPF/CNPJ, no código do serviço e no número da nota
  if (/^[\d.\-/\s]+$/.test(t)) {
    const digitos = t.replace(/\D/g, "");
    return [l.tomadorDocumento, l.servico, l.origemTexto].some((x) => x.replace(/\D/g, "").includes(digitos));
  }
  const texto = normalizar(`${l.tomadorNome} ${l.tomadorDocumento} ${l.servico} ${l.descricao} ${l.origemTexto}`);
  return t.split(/\s+/).every((p) => texto.includes(p));
}

/** Ordena as linhas pela coluna escolhida (padrão: tomador de A a Z, pedido do José em 15/12/2026). */
export function ordenar(linhas: LinhaEscolher[], coluna: Coluna, crescente: boolean): LinhaEscolher[] {
  const chave = (l: LinhaEscolher): string | number =>
    coluna === "valor" ? l.valor : coluna === "servico" ? l.servico : coluna === "descricao" ? l.descricao : coluna === "origem" ? l.origemTexto : l.tomadorNome;
  return [...linhas].sort((a, b) => {
    const x = chave(a), y = chave(b);
    const r = typeof x === "number" && typeof y === "number" ? x - y : comparar(String(x), String(y));
    return (crescente ? r : -r) || comparar(a.tomadorNome, b.tomadorNome);
  });
}

/**
 * Passo 1 do Repetir mês anterior com pesquisa e ordem (pedido do José, 15/12/2026). A pesquisa só esconde
 * linhas: as marcadas que ficam escondidas continuam marcadas e vão junto ao criar os rascunhos, e o aviso
 * embaixo da caixa diz quantas são. "Marcar todas" vale só para as que aparecem.
 */
export function EscolherNotas({ linhas, mes }: { linhas: LinhaEscolher[]; mes: string }) {
  const [termo, setTermo] = useState("");
  const [coluna, setColuna] = useState<Coluna>("tomador");
  const [crescente, setCrescente] = useState(true);
  const [escondidasMarcadas, setEscondidasMarcadas] = useState(0);
  const corpo = useRef<HTMLTableSectionElement>(null);

  const ordenadas = useMemo(() => ordenar(linhas, coluna, crescente), [linhas, coluna, crescente]);
  const visiveis = useMemo(() => new Set(linhas.filter((l) => confere(l, termo)).map((l) => l.chave)), [linhas, termo]);
  const livres = linhas.some((l) => !l.bloqueada);

  // a caixa "Marcar todas" do cabeçalho olha só as linhas que aparecem: avisa o formulário quando a pesquisa muda
  useEffect(() => { corpo.current?.closest("form")?.dispatchEvent(new Event("change")); }, [termo]);

  // conta as marcadas que a pesquisa esconde (lê as caixas de verdade, que guardam o que a pessoa marcou)
  const contarEscondidas = (vis: Set<string>) => {
    const cx = corpo.current ? [...corpo.current.querySelectorAll<HTMLInputElement>("input[type=checkbox][name=chave]:not(:disabled)")] : [];
    setEscondidasMarcadas(cx.filter((c) => c.checked && !vis.has(c.value)).length);
  };

  const clicar = (c: Coluna) => {
    if (c === coluna) setCrescente(!crescente);
    else { setColuna(c); setCrescente(c !== "valor"); }
  };

  const cabecalho = (c: Coluna) => {
    const ativa = c === coluna;
    return (
      <th className={c === "valor" ? "num" : undefined} aria-sort={ativa ? (crescente ? "ascending" : "descending") : "none"}>
        <button type="button" className="ordenar" onClick={() => clicar(c)} title={`Ordenar por ${ROTULOS[c].toLowerCase()}`}>
          {ROTULOS[c]}<span aria-hidden="true" className={ativa ? "seta ativa" : "seta"}>{ativa ? (crescente ? " ▲" : " ▼") : " ↕"}</span>
        </button>
      </th>
    );
  };

  return (
    <>
      <div className="busca-repetir largo">
        <input
          type="search"
          placeholder="Pesquisar tomador, CPF/CNPJ, serviço ou descrição"
          aria-label="Pesquisar nas notas do mês anterior"
          value={termo}
          onChange={(e) => {
            const t = e.target.value;
            setTermo(t);
            contarEscondidas(new Set(linhas.filter((l) => confere(l, t)).map((l) => l.chave)));
          }}
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
        />
        {termo && <button type="button" className="secundario" onClick={() => { setTermo(""); setEscondidasMarcadas(0); }}>Limpar pesquisa</button>}
        <span className="suave">
          {termo ? `Mostrando ${visiveis.size} de ${linhas.length}` : `${linhas.length} nota${linhas.length === 1 ? "" : "s"}`}
          {" · "}ordem: {ROTULOS[coluna].toLowerCase()} {coluna === "valor" ? (crescente ? "(menor primeiro)" : "(maior primeiro)") : crescente ? "(A a Z)" : "(Z a A)"}
        </span>
      </div>
      {termo && escondidasMarcadas > 0 && (
        <p className="msg alerta largo" style={{ margin: 0 }}>
          {escondidasMarcadas === 1 ? "1 nota marcada está escondida pela pesquisa e continua marcada." : `${escondidasMarcadas} notas marcadas estão escondidas pela pesquisa e continuam marcadas.`}{" "}
          Ao criar os rascunhos, elas vão junto. Limpe a pesquisa para ver todas.
        </p>
      )}
      <div className="tabela largo" onChange={() => contarEscondidas(visiveis)}>
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}>{livres && <MarcarTodas nome="chave" rotulo={termo ? "Marcar as que aparecem" : "Marcar todas"} />}</th>
              {cabecalho("tomador")}{cabecalho("servico")}{cabecalho("descricao")}{cabecalho("valor")}{cabecalho("origem")}
            </tr>
          </thead>
          <tbody ref={corpo}>
            {ordenadas.map((c) => (
              <tr key={c.chave} hidden={!visiveis.has(c.chave)}>
                <td><input type="checkbox" name="chave" value={c.chave} defaultChecked={!c.bloqueada} disabled={c.bloqueada} aria-label={`Repetir ${c.tomadorNome}`} /></td>
                <td>
                  <strong>{c.tomadorNome}</strong>
                  <span className="suave">{c.tomadorDocumento}</span>
                </td>
                <td className="nowrap">{c.servico || "—"}</td>
                <td>
                  <span style={{ whiteSpace: "pre-line" }}>{c.descricao || "—"}</span>
                  {c.jaRepetida && <span className="suave"> · já repetida em {mes}</span>}
                  {c.impedimento && <span className="suave" style={{ color: "var(--erro)", display: "block" }}>Não dá para repetir: {c.impedimento}</span>}
                </td>
                <td className="num"><b>{c.valorTexto}</b></td>
                <td className="nowrap"><span className={c.origemSistema ? "etiqueta" : "etiqueta adn"}>{c.origemTexto}</span></td>
              </tr>
            ))}
            {visiveis.size === 0 && (
              <tr><td colSpan={6} className="suave">Nenhuma nota com “{termo}”. Confira o que digitou ou clique em Limpar pesquisa.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
