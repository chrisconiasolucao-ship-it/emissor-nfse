import { documento } from "@/lib/formato";
import { supabaseServidor } from "@/lib/supabase/server";

/**
 * Escritório sem empresa aberta: escolher a empresa e ir direto para agendar (cadastro na mão ou a partir do
 * Repetir mês anterior). Abre a empresa pelo /api/empresa-atual, como a troca de empresa do topo.
 */
export async function EscolherEmpresaAgendar() {
  const { data } = await (await supabaseServidor()).from("empresa").select("id, razao_social, cnpj").eq("ativa", true).order("razao_social").limit(2000);
  const empresas = data ?? [];
  return (
    <section className="cartao" aria-labelledby="t-agendar" style={{ marginTop: 18 }}>
      <div className="cartao-cab"><h2 id="t-agendar" style={{ margin: 0 }}>Agendar notas</h2><span className="suave">Escolha a empresa e o jeito de agendar.</span></div>
      {empresas.length === 0 ? <p className="suave" style={{ margin: 0 }}>Nenhuma empresa ativa.</p> : (
        <form method="get" action="/api/empresa-atual" className="acoes" style={{ alignItems: "end", flexWrap: "wrap" }}>
          <label style={{ minWidth: 320, flex: 1 }}>Empresa
            <select name="id" required defaultValue="">
              <option value="" disabled>Escolha a empresa</option>
              {empresas.map((e) => <option key={e.id} value={e.id}>{e.razao_social} · {documento(e.cnpj)}</option>)}
            </select>
          </label>
          <button type="submit" name="para" value="/notas/repetir?agendar=1">Repetir mês anterior e agendar</button>
          <button type="submit" name="para" value="/agendadas?nova=1" className="secundario">Cadastrar uma recorrência</button>
        </form>
      )}
    </section>
  );
}
