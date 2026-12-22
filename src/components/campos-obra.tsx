"use client";

import { useRef, useState } from "react";
import { buscarCep } from "@/app/(app)/cep/actions";
import { DEFINIR_MUNICIPIO } from "@/components/campo-municipio";
import type { Obra } from "@/lib/nfse/obra";

type Endereco = { cep: string; logradouro: string; numero: string; complemento: string; bairro: string };

/**
 * Dados da obra (E0370): CNO/CEI ou endereço, um dos dois. Com o CEP, busca a rua e o bairro e ajusta o município da
 * prestação do mesmo formulário, porque a Receita exige que os dois sejam da mesma cidade (E0380).
 */
export function CamposObra({ obra, tomador }: { obra?: Obra | null; /** a tela tem os campos do tomador: oferece copiar o endereço dele */ tomador?: boolean }) {
  const ref = useRef<HTMLFieldSetElement>(null);
  const ultimo = useRef(0);
  const [tipo, setTipo] = useState<Obra["tipo"]>(obra?.tipo ?? "cno");
  const [cno, setCno] = useState(obra?.tipo === "cno" ? obra.cno : "");
  const [insc, setInsc] = useState(obra?.inscricaoImobiliaria ?? "");
  const [end, setEnd] = useState<Endereco>(obra?.tipo === "endereco"
    ? { cep: obra.cep, logradouro: obra.logradouro, numero: obra.numero, complemento: obra.complemento ?? "", bairro: obra.bairro }
    : { cep: "", logradouro: "", numero: "", complemento: "", bairro: "" });
  const [aviso, setAviso] = useState<{ erro?: boolean; texto: string } | null>(null);
  const mudar = (c: keyof Endereco) => (e: React.ChangeEvent<HTMLInputElement>) => setEnd((a) => ({ ...a, [c]: e.target.value }));

  function campo(nome: string): HTMLInputElement | null {
    const f = ref.current?.form?.elements.namedItem(nome);
    return f instanceof HTMLInputElement ? f : null;
  }
  /** Município da prestação = cidade da obra; devolve se mudou. */
  function ajustarMunicipio(cod: string | null): boolean {
    const m = campo("cod_municipio_prestacao");
    if (!m || !cod || m.value === cod) return false;
    m.dispatchEvent(new CustomEvent(DEFINIR_MUNICIPIO, { detail: cod }));
    return true;
  }

  async function digitarCep(v: string) {
    setEnd((a) => ({ ...a, cep: v }));
    const n = ++ultimo.current;
    const cep = v.replace(/\D/g, "");
    if (cep.length !== 8) { setAviso(null); return; }
    setAviso({ texto: "Buscando o CEP…" });
    const r = await buscarCep(cep).catch(() => ({ erro: "A busca do CEP não respondeu. Preencha o endereço à mão." }));
    if (n !== ultimo.current) return;
    if ("erro" in r) { setAviso({ erro: true, texto: r.erro }); return; }
    const d = r.dados;
    setEnd((a) => ({ ...a, logradouro: d.logradouro || a.logradouro, bairro: d.bairro || a.bairro }));
    const mudou = ajustarMunicipio(d.codMunicipio);
    setAviso({ texto: `CEP de ${d.cidade}/${d.uf}.${mudou ? " O município da prestação foi ajustado para a cidade da obra." : ""} Confira a rua, o número e o bairro.` });
  }

  function copiarTomador() {
    ++ultimo.current;
    const v = (n: string) => campo(`tomador_${n}`)?.value.trim() ?? "";
    if (!v("cep") && !v("logradouro")) { setAviso({ erro: true, texto: "O tomador está sem endereço nesta nota. Preencha à mão." }); return; }
    setEnd({ cep: v("cep"), logradouro: v("logradouro"), numero: v("numero"), complemento: v("complemento"), bairro: v("bairro") });
    const mudou = ajustarMunicipio(v("cod_municipio") || null);
    setAviso({ texto: `Endereço do tomador copiado.${mudou ? " O município da prestação foi ajustado para a cidade da obra." : ""} Confira se a obra é mesmo neste endereço.` });
  }

  return (
    <fieldset ref={ref} className="largo grade bloco-obra">
      <legend>Dados da obra</legend>
      <p className="suave largo" style={{ margin: 0 }}>A Receita exige a obra neste tipo de serviço. Informe o CNO; se a obra não tem CNO, informe o endereço dela.</p>
      <input type="hidden" name="obra_tipo" value={tipo} />
      <div className="largo opcoes-obra" role="group" aria-label="Como identificar a obra">
        <button type="button" className={`mini${tipo === "cno" ? "" : " secundario"}`} aria-pressed={tipo === "cno"} onClick={() => setTipo("cno")}>Tenho o CNO ou CEI</button>
        <button type="button" className={`mini${tipo === "endereco" ? "" : " secundario"}`} aria-pressed={tipo === "endereco"} onClick={() => setTipo("endereco")}>Informar o endereço da obra</button>
      </div>
      {tipo === "cno" ? (
        <label>CNO ou CEI da obra<input name="obra_cno" value={cno} onChange={(e) => setCno(e.target.value)} inputMode="numeric" maxLength={20} autoComplete="off" placeholder="12 números" /></label>
      ) : (
        <>
          {tomador && <div className="largo"><button type="button" className="link" onClick={copiarTomador}>A obra é no endereço do tomador: copiar</button></div>}
          <label>CEP da obra<input name="obra_cep" value={end.cep} onChange={(e) => void digitarCep(e.target.value)} inputMode="numeric" maxLength={10} autoComplete="off" /></label>
          <label>Rua da obra<input name="obra_logradouro" value={end.logradouro} onChange={mudar("logradouro")} maxLength={255} autoComplete="off" /></label>
          <label>Número<input name="obra_numero" value={end.numero} onChange={mudar("numero")} maxLength={60} autoComplete="off" placeholder="S/N se não tiver" /></label>
          <label>Complemento<input name="obra_complemento" value={end.complemento} onChange={mudar("complemento")} maxLength={156} autoComplete="off" /></label>
          <label>Bairro da obra<input name="obra_bairro" value={end.bairro} onChange={mudar("bairro")} maxLength={60} autoComplete="off" /></label>
        </>
      )}
      <label>Inscrição imobiliária (opcional)<input name="obra_inscricao" value={insc} onChange={(e) => setInsc(e.target.value)} maxLength={30} autoComplete="off" placeholder="número do IPTU" /></label>
      {tipo === "endereco" && aviso && <p className={`${aviso.erro ? "aviso-campo" : "suave"} largo`} role="status" style={{ margin: 0 }}>{aviso.texto}</p>}
    </fieldset>
  );
}
