"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { buscarDadosCnpj, buscarDadosCpf } from "@/app/(app)/cnpj/actions";
import type { PreenchimentoCnpj } from "@/lib/empresa/consulta-cnpj";
import { DEFINIR_MUNICIPIO } from "@/components/campo-municipio";

type Chave = Exclude<keyof PreenchimentoCnpj, "aviso" | "tributacao">;

const SELO: Record<Exclude<PreenchimentoCnpj["tributacao"], "">, { texto: string; classe: string }> = {
  SIMPLES: { texto: "Simples Nacional", classe: "simples" },
  MEI: { texto: "MEI (Simples)", classe: "mei" },
  NAO_OPTANTE: { texto: "Não optante pelo Simples", classe: "nao-optante" },
};

/**
 * Campo de CPF/CNPJ que, ao completar um CNPJ, busca os dados públicos (BrasilAPI) e preenche os outros campos do
 * mesmo formulário. `campos` liga cada dado ao `name` do campo. Só preenche campo vazio (ou ainda com o valor da
 * busca anterior), para não apagar o que o usuário digitou; o botão "Buscar de novo" substitui tudo. Se a consulta
 * falhar ou demorar, o cadastro segue à mão.
 */
export function CampoCnpj({ name, defaultValue, required, campos, tipo, municipio, buscarAoAbrir, tributacaoInicial, procurarCpf }: {
  name: string;
  defaultValue?: string;
  required?: boolean;
  campos: Partial<Record<Chave, string>>;
  /** name do select CPF/CNPJ, ajustado sozinho pelo tamanho do número */
  tipo?: string;
  /** name do campo escondido do município (CampoMunicipio) */
  municipio?: string;
  /** já abre buscando, quando o CNPJ veio digitado de outra tela */
  buscarAoAbrir?: boolean;
  /** tributação já gravada (edição): mostra o selo ao abrir */
  tributacaoInicial?: string | null;
  /** tomador: com CPF completo, procura o mesmo CPF nos cadastros do escritório (não há consulta pública de CPF) */
  procurarCpf?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const preenchido = useRef<Record<string, string>>({});
  const ultimo = useRef(0);
  // já gravado (edição): mostra o botão de buscar, sem buscar sozinho (exceto com buscarAoAbrir)
  const [cnpj, setCnpj] = useState(() => { const d = String(defaultValue ?? "").replace(/\D/g, ""); return d.length === 14 ? d : ""; });
  const [selo, setSelo] = useState<{ alvo: Element; trib: PreenchimentoCnpj["tributacao"] } | null>(null);
  const [estado, setEstado] = useState<{ tipo: "carregando" | "ok" | "erro"; texto: string } | null>(null);

  function campo(nome: string) {
    const f = ref.current?.form?.elements.namedItem(nome);
    return f instanceof HTMLInputElement || f instanceof HTMLSelectElement || f instanceof HTMLTextAreaElement ? f : null;
  }

  function preencher(d: PreenchimentoCnpj, substituir: boolean) {
    const alvo = ref.current?.form?.querySelector("[data-selo-tributacao]");
    setSelo(alvo ? { alvo, trib: d.tributacao } : null);
    const oculto = campo("tributacao");
    if (oculto) oculto.value = d.tributacao;
    const anterior = preenchido.current;
    const agora: Record<string, string> = {};
    for (const [chave, nome] of Object.entries(campos) as [Chave, string][]) {
      const valor = d[chave];
      if (!valor) continue;
      if (nome === municipio) {
        const oculto = campo(nome);
        if (oculto && (substituir || !oculto.value || oculto.value === anterior[nome])) {
          oculto.dispatchEvent(new CustomEvent(DEFINIR_MUNICIPIO, { detail: valor }));
          agora[nome] = valor;
        }
        continue;
      }
      const el = campo(nome);
      if (!el) continue;
      if (substituir || el instanceof HTMLSelectElement || !el.value.trim() || el.value === anterior[nome]) { el.value = valor; agora[nome] = valor; }
    }
    preenchido.current = { ...anterior, ...agora };
  }

  async function buscar(c: string, substituir: boolean) {
    const n = ++ultimo.current;
    setEstado({ tipo: "carregando", texto: "Buscando os dados do CNPJ na Receita…" });
    const r = await buscarDadosCnpj(c);
    if (n !== ultimo.current) return;
    if ("erro" in r) { setEstado({ tipo: "erro", texto: `${r.erro} Você pode preencher à mão.` }); return; }
    const d = r.dados;
    preencher(d, substituir);
    const extra = !campos.nome_fantasia && d.nome_fantasia ? ` Nome fantasia: ${d.nome_fantasia}.` : "";
    setEstado({ tipo: d.aviso ? "erro" : "ok", texto: `${d.aviso ? d.aviso + " " : ""}Dados preenchidos pela consulta do CNPJ. Confira antes de salvar.${extra}` });
  }

  async function buscarCpf(c: string) {
    const n = ++ultimo.current;
    setEstado({ tipo: "carregando", texto: "Procurando este CPF nos cadastros do escritório…" });
    const r = await buscarDadosCpf(c);
    if (n !== ultimo.current) return;
    if ("erro" in r) { setEstado({ tipo: "erro", texto: r.erro }); return; }
    if ("nada" in r) { setEstado({ tipo: "ok", texto: "CPF novo: a Receita não libera os dados de pessoa física. Digite o nome e o endereço (o CEP completa a rua)." }); return; }
    preencher(r.dados, false);
    setSelo(null);
    setEstado({ tipo: "ok", texto: `Dados copiados do cadastro deste CPF${r.empresa ? ` em ${r.empresa}` : ""}. Confira antes de salvar.` });
  }

  function digitar(v: string) {
    const num = v.replace(/\D/g, "");
    const sel = tipo ? campo(tipo) : null;
    if (sel && (num.length === 11 || num.length === 14)) sel.value = num.length === 14 ? "CNPJ" : "CPF";
    if (num.length === 14 && num !== cnpj) { setCnpj(num); void buscar(num, false); }
    else if (num.length === 11 && procurarCpf) {
      // espera parar de digitar: um CNPJ passa pelos 11 dígitos no caminho
      setCnpj(""); setSelo(null); setEstado(null); const n = ++ultimo.current;
      setTimeout(() => { if (n === ultimo.current && ref.current?.value.replace(/\D/g, "") === num) void buscarCpf(num); }, 700);
    }
    else if (num.length !== 14) {
      setCnpj(""); ++ultimo.current; setEstado(null); setSelo(null);
      const oculto = campo("tributacao");
      if (oculto) oculto.value = "";
    }
  }

  useEffect(() => {
    const t = tributacaoInicial;
    const alvo = ref.current?.form?.querySelector("[data-selo-tributacao]");
    if (alvo && (t === "MEI" || t === "SIMPLES" || t === "NAO_OPTANTE")) setSelo({ alvo, trib: t });
    // só ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!buscarAoAbrir || !ref.current) return;
    const num = ref.current.value.replace(/\D/g, "");
    if (num.length === 14) void buscar(num, false);
    else if (num.length === 11 && procurarCpf) void buscarCpf(num);
    else digitar(ref.current.value);
    // só ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <input ref={ref} name={name} defaultValue={defaultValue} required={required} inputMode="numeric" autoComplete="off" placeholder={procurarCpf ? "CPF ou CNPJ: os dados vêm sozinhos" : "Com CNPJ, os dados vêm sozinhos"}
        onChange={(e) => digitar(e.target.value)} />
      {estado && <span className={estado.tipo === "erro" ? "aviso-campo" : "suave"} role="status">
        {estado.tipo === "carregando" && <span className="giro" aria-hidden />}{estado.texto}
      </span>}
      {selo && createPortal(
        <span className="selo-trib-rotulo">Tributação na Receita
          {selo.trib
            ? <span className={`selo-trib ${SELO[selo.trib].classe}`}>{SELO[selo.trib].texto}</span>
            : <span className="selo-trib">Não informada</span>}
        </span>,
        selo.alvo,
      )}
      {cnpj && estado?.tipo !== "carregando" && (
        <button type="button" className="link" onClick={() => void buscar(cnpj, true)}>{estado ? "Buscar de novo e substituir os dados" : "Buscar os dados na Receita"}</button>
      )}
    </>
  );
}
