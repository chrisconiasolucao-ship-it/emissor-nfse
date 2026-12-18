import { OPCOES_REGIME } from "@/lib/empresa/regime";

/** Opções do campo Regime (Simples, MEI e Regime Normal). */
export function OpcoesRegime() {
  return (
    <>
      {OPCOES_REGIME.map((o) => (
        <option key={o.valor} value={o.valor}>{o.rotulo}</option>
      ))}
    </>
  );
}

type Pct = number | string | null | undefined;
const mostrar = (v: Pct) => (v === null || v === undefined || v === "" ? "" : String(v).replace(".", ","));

/** Regime Normal: percentuais aproximados de tributos que vão na nota (Lei 12.741, pTotTrib da DPS). */
export function CamposTributosAproximados({ fed, est, mun }: { fed?: Pct; est?: Pct; mun?: Pct }) {
  return (
    <>
      <label className="so-regime-normal">Tributos federais aprox. (%)<input name="p_trib_fed" inputMode="decimal" placeholder="ex.: 13,45" defaultValue={mostrar(fed)} /><span className="suave">Lucro Presumido/Real: vai na nota como total aproximado de tributos.</span></label>
      <label className="so-regime-normal">Tributos estaduais aprox. (%)<input name="p_trib_est" inputMode="decimal" placeholder="ex.: 0,00" defaultValue={mostrar(est)} /></label>
      <label className="so-regime-normal">Tributos municipais aprox. (%)<input name="p_trib_mun" inputMode="decimal" placeholder="ex.: 5,00" defaultValue={mostrar(mun)} /><span className="suave">Em branco nos três: a nota sai sem o total aproximado.</span></label>
    </>
  );
}
