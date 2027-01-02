import { Formulario } from "@/components/formulario";
import { eEscritorio, podeGerirEmpresa } from "@/lib/auth/permissoes";
import { reais } from "@/lib/money";
import { supabaseServidor } from "@/lib/supabase/server";
import { importarExtratos, preencherComNotas, salvarHistorico, salvarInicioAtividade } from "../actions";
import { CabecalhoDas } from "../cabecalho";
import { campo, competenciaDaTela, contextoDas, nomeMes } from "../contexto";
import { carregarApuracao } from "../dados";
import { INICIO_JANELA_NOVA } from "@/lib/das/apuracao";
import { CredencialEmpresa, CredencialReceita } from "./credencial";

export const dynamic = "force-dynamic";
// guardar a credencial testa o acesso na Receita
export const maxDuration = 60;

const ORIGEM: Record<string, string> = { manual: "digitado", pgdas: "extrato PGDAS-D", notas: "notas do sistema" };

/** TEU DAS, tela Configurações: credencial da Receita (do escritório e, sem procuração, da empresa) e receitas e folhas anteriores (da empresa). */
export default async function ConfiguracoesDas({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { perfil, empresa, bloqueio } = await contextoDas();
  const credencial = eEscritorio(perfil) ? <CredencialReceita perfil={perfil} /> : null;
  if (!empresa || bloqueio) {
    return <><div className="cab"><div><h1>TEU DAS</h1><p>{empresa ? `${empresa.razao_social} · configurações` : "Configurações"}</p></div></div>{credencial}<div className="cartao"><p>{bloqueio}</p></div></>;
  }
  const competencia = competenciaDaTela((await searchParams).c);
  const { meses, emp, historico, doGrupo, a, erroHist } = await carregarApuracao(await supabaseServidor(), empresa, competencia);
  const edita = podeGerirEmpresa(perfil, empresa.id);
  const doMes = (m: string) => historico.find((h) => h.competencia === m);
  const deOutro = doGrupo.filter((h) => h.empresa_id !== empresa.id).length;
  const falta = a.incompleto || a.mesesSemDado.length > 0;
  return (
    <>
      <CabecalhoDas tela="configuracoes" razaoSocial={empresa.razao_social} competencia={competencia} />
      {erroHist && <div className="msg alerta">Rode o SQL 0031_das_historico.sql no banco para guardar o histórico.</div>}
      {credencial}
      {edita && <CredencialEmpresa perfil={perfil} empresa={{ id: empresa.id, cnpj: empresa.cnpj }} />}
      <section className="cartao">
        <div className="cartao-cab">
          <h2 style={{ margin: 0 }}>Receitas e folhas anteriores</h2>
          <span className={falta ? "selo na_fila" : "selo autorizada"}>{falta ? a.mesesSemDado.length === 1 ? "falta 1 mês" : `faltam ${a.mesesSemDado.length} meses` : "completo"}</span>
        </div>
        <p><strong>Só desta empresa:</strong> {nomeMes(meses[0]!)} a {nomeMes(meses[meses.length - 1]!)}, os 12 meses {competencia >= INICIO_JANELA_NOVA ? "antes do mês anterior a" : "antes de"} {nomeMes(competencia)}.</p>
        {deOutro > 0 && <div className="msg alerta">{deOutro} {deOutro === 1 ? "mês veio" : "meses vieram"} de outro estabelecimento do mesmo CNPJ básico.</div>}
        <p className="suave">Base do RBT12 e do fator R na apuração de {nomeMes(competencia)}. A receita e a folha do próprio mês ficam em Apuração do mês. O jeito mais rápido é importar o extrato do PGDAS-D: cada extrato traz 20 meses anteriores e o próprio mês.</p>
        {edita ? (
          <>
            <Formulario acao={importarExtratos} className="grade" botao={<button type="submit">Importar extrato</button>}>
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <label>Extrato do PGDAS-D (PDF, pode escolher vários)<input type="file" name="extratos" accept="application/pdf,.pdf" multiple required /></label>
            </Formulario>
            <Formulario key={competencia} acao={salvarHistorico} botao={<button type="submit">Salvar os 12 meses</button>}>
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <input type="hidden" name="competencia" value={competencia} />
              <div className="tabela sem-borda">
                <table>
                  <thead><tr><th>Mês</th><th>Receita bruta (R$)</th><th>Folha do mês (R$)</th><th>Origem</th></tr></thead>
                  <tbody>
                    {meses.map((m) => {
                      const h = doMes(m);
                      return (
                        <tr key={m}>
                          <td>{nomeMes(m)}</td>
                          <td><input name={`receita_${m}`} inputMode="decimal" defaultValue={campo(h?.receita)} aria-label={`Receita de ${nomeMes(m)}`} /></td>
                          <td><input name={`folha_${m}`} inputMode="decimal" defaultValue={campo(h?.folha)} aria-label={`Folha de ${nomeMes(m)}`} /></td>
                          <td className="suave">{h ? ORIGEM[h.origem] ?? h.origem : "vazio"}<input type="hidden" name={`origem_${m}`} value={h?.origem === "pgdas" ? "pgdas" : "manual"} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Formulario>
            <div className="acoes" style={{ marginTop: 8 }}>
              <Formulario acao={preencherComNotas} className="em-linha" botao={<button type="submit" className="secundario">Preencher meses vazios com as notas</button>}>
                <input type="hidden" name="empresa_id" value={empresa.id} />
                <input type="hidden" name="competencia" value={competencia} />
              </Formulario>
            </div>
          </>
        ) : (
          <div className="tabela sem-borda">
            <table>
              <thead><tr><th>Mês</th><th className="num">Receita bruta</th><th className="num">Folha</th></tr></thead>
              <tbody>{meses.map((m) => { const h = doMes(m); return <tr key={m}><td>{nomeMes(m)}</td><td className="num">{reais(h?.receita)}</td><td className="num">{reais(h?.folha)}</td></tr>; })}</tbody>
            </table>
          </div>
        )}
      </section>
      {edita && (
        <section className="cartao">
          <h2 style={{ marginTop: 0 }}>Início de atividade</h2>
          <p className="suave">Só para empresa com menos de 12 meses: o RBT12 passa a ser proporcional. Deixe em branco para empresa mais antiga.</p>
          <Formulario acao={salvarInicioAtividade} className="grade" botao={<button type="submit" className="secundario">Salvar</button>}>
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <label>Data de início<input type="date" name="inicio" defaultValue={(emp?.das_inicio_atividade as string | null) ?? ""} /></label>
          </Formulario>
        </section>
      )}
    </>
  );
}
