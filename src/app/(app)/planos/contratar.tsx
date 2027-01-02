"use client";

import { useState } from "react";
import { Formulario } from "@/components/formulario";
import { faixaPara, type Faixa } from "@/lib/cobranca/regras";
import { dinheiro, reais } from "@/lib/money";
import { linkSuporte } from "@/lib/suporte";
import { contratarPlano } from "./actions";

type Dados = { nome: string; documento: string; email: string; telefone: string };

/** Quantas empresas → plano indicado → dados de quem paga → Contratar. */
export function Contratar({ faixas, sugestao, minimo, vencimento, dados, regras }: { faixas: Faixa[]; sugestao: number; minimo: number; vencimento: string; dados: Dados; regras: string }) {
  const [qtd, setQtd] = useState(String(sugestao));
  const n = Number(qtd);
  const valida = Number.isInteger(n) && n >= Math.max(1, minimo);
  const faixa = valida ? faixaPara(faixas, n) : null;
  const extras = faixa ? Math.max(0, n - faixa.ate_empresas) : 0;
  return (
    <section className="cartao" aria-labelledby="t-contratar">
      <h2 id="t-contratar">Contratar</h2>
      <Formulario acao={contratarPlano} className="grade" botao={<button type="submit" disabled={!faixa}>{faixa ? `Contratar por ${reais(faixa.valor)} por mês` : "Contratar"}</button>}>
        <label className="largo plano-qtd">Quantas empresas vão emitir nota?
          <input name="empresas" type="number" min={Math.max(1, minimo)} required value={qtd} onChange={(e) => setQtd(e.target.value)} />
        </label>
        <div className="largo planos" aria-live="polite">
          {faixas.map((f) => (
            <button type="button" key={f.ate_empresas} className={`plano${faixa?.ate_empresas === f.ate_empresas ? " escolhido-plano" : ""}`} aria-pressed={faixa?.ate_empresas === f.ate_empresas} disabled={f.ate_empresas < minimo} onClick={() => setQtd(String(f.ate_empresas))}>
              <span>Até {f.ate_empresas} {f.ate_empresas === 1 ? "empresa" : "empresas"}</span>
              <strong>{reais(f.valor)}</strong>
              <span>por mês</span>
              {f.valor_extra && <span>+ {reais(f.valor_extra)} por empresa a mais</span>}
            </button>
          ))}
        </div>
        {!valida && <p className="largo suave">{minimo > 1 ? `Informe pelo menos ${minimo}: são as empresas que já emitiram nota aqui.` : "Informe a quantidade de empresas."}</p>}
        {valida && !faixa && <p className="largo msg alerta">Para essa quantidade, <a href={linkSuporte(`Olá! Quero um plano de emissão para ${n} empresas.`)} target="_blank" rel="noopener noreferrer">fale com o suporte no WhatsApp</a>.</p>}
        {extras > 0 && <p className="largo suave">As empresas acima de {faixa!.ate_empresas} somam {reais(faixa!.valor_extra)} cada, conforme começarem a emitir.</p>}
        <input type="hidden" name="valor_visto" value={faixa ? dinheiro(faixa.valor) : ""} />
        <label>Nome de quem paga<input name="nome" required defaultValue={dados.nome} /></label>
        <label>CNPJ ou CPF<input name="documento" inputMode="numeric" required defaultValue={dados.documento} /></label>
        <label>E-mail que recebe a cobrança<input name="email" type="email" required defaultValue={dados.email} /></label>
        <label>WhatsApp ou telefone (opcional)<input name="telefone" defaultValue={dados.telefone} /></label>
        <label className="largo aceite-plano"><input type="checkbox" name="aceite" required /><span>Concordo com a mensalidade{faixa ? ` de ${reais(faixa.valor)}` : ""}, com o 1º vencimento em {vencimento}. {regras}</span></label>
      </Formulario>
    </section>
  );
}
