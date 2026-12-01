import Link from "next/link";
import { Formulario } from "@/components/formulario";
import { eEscritorio, podeGerirEmpresa } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { dozeMeses, mesAntes, montarApuracao, type MesHistorico } from "@/lib/das/apuracao";
import { empresaAtual } from "@/lib/empresa-atual";
import { semDuplicadas } from "@/lib/notas/importadas";
import { competenciaAtual } from "@/lib/importacao/repetir-mes";
import { reais } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import { importarExtratos, preencherComNotas, salvarHistorico, salvarInicioAtividade } from "./actions";

export const dynamic = "force-dynamic";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]}/${c.slice(0, 4)}`;
const pct = (v: string) => `${v.replace(".", ",")}%`;
const ORIGEM: Record<string, string> = { manual: "digitado", pgdas: "extrato PGDAS-D", notas: "notas do sistema" };
const campo = (v: number | string | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

/** TEU DAS: prévia da apuração do mês pelas notas emitidas + histórico de 12 meses (RBT12 e fator R). */
export default async function Das({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const perfil = await perfilAtual();
  const empresa = await empresaAtual(perfil);
  const cab = (sub: string) => (
    <div className="cab"><div><h1>TEU DAS (Simples Nacional)</h1><p>{sub}</p></div></div>
  );
  if (!empresa) {
    return <>{cab("Apuração do Simples Nacional a partir das notas emitidas.")}<div className="cartao"><p>Abra uma empresa no <Link href="/empresas">Painel inicial</Link> para ver o DAS dela.</p></div></>;
  }
  const { data: ligado } = await supabaseAdmin().from("empresa_modulo").select("ligado").eq("empresa_id", empresa.id).eq("modulo", "das").maybeSingle();
  if (!ligado?.ligado) {
    return <>{cab(empresa.razao_social)}<div className="cartao"><p>O TEU DAS ainda não está ligado nesta empresa.{eEscritorio(perfil) && <> Ligue em <Link href={`/empresas/${empresa.id}`}>Cadastro da empresa › Módulos desta empresa</Link>.</>}</p></div></>;
  }
  const { c } = await searchParams;
  const competencia = c && /^\d{4}-\d{2}$/.test(c) ? `${c}-01` : mesAntes(competenciaAtual(), 1);
  const meses = dozeMeses(competencia);
  const db = await supabaseServidor();
  // Matriz e filiais (empresas da conta com o mesmo CNPJ básico) apuram juntas: um RBT12, uma parcela por estabelecimento.
  const { data: grupo } = await db.from("empresa").select("id, cnpj, cod_municipio, cativ_sn, regime_iss, das_inicio_atividade")
    .like("cnpj", `${empresa.cnpj.slice(0, 8)}%`).eq("ativa", true);
  const estabs = (grupo ?? []).length > 0 ? grupo! : [];
  const ids = estabs.map((e) => String(e.id));
  const emp = estabs.find((e) => e.id === empresa.id);
  const [{ data: notas }, { data: importadas }, { data: servicos }, { data: hist, error: erroHist }] = await Promise.all([
    db.from("nota").select("empresa_id, numero_nfse, valor_servico, iss_retido, servico_id, documento_id, cod_municipio_prestacao").in("empresa_id", ids).eq("situacao", "autorizada").eq("competencia", competencia).limit(20000),
    db.from("nfse_importada").select("empresa_id, numero_nfse, valor, iss_retido, cod_municipio, situacao, lida").in("empresa_id", ids).eq("papel", "prestada").eq("competencia", competencia).limit(20000),
    db.from("servico").select("id, cativ_sn").in("empresa_id", ids),
    db.from("das_historico").select("empresa_id, competencia, receita, folha, origem").in("empresa_id", ids).in("competencia", meses),
  ]);
  // município de incidência das notas do sistema: lido do XML autorizado (nfse_valores); sem ele, o da prestação
  const docs = (notas ?? []).map((n) => n.documento_id).filter(Boolean) as string[];
  const { data: valores } = docs.length ? await db.from("nfse_valores").select("documento_id, cod_municipio").in("documento_id", docs) : { data: [] };
  const incid = new Map((valores ?? []).map((v) => [String(v.documento_id), (v.cod_municipio as string | null) ?? null]));
  const cativ = new Map((servicos ?? []).map((x) => [String(x.id), (x.cativ_sn as string | null) ?? null]));
  const estab = new Map(estabs.map((e) => [String(e.id), e]));
  const daNota = (empresaId: string) => {
    const e = estab.get(empresaId);
    return { estabelecimento: String(e?.cnpj ?? ""), municipioEstabelecimento: (e?.cod_municipio as string | null) ?? null, cativEmpresa: (e?.cativ_sn as string | null) ?? null };
  };
  const doSistema = (notas ?? []).map((n) => ({
    ...daNota(String(n.empresa_id)),
    valor_servico: n.valor_servico, iss_retido: n.iss_retido,
    cativ_sn: n.servico_id ? cativ.get(String(n.servico_id)) ?? null : null,
    municipioIncidencia: (n.documento_id ? incid.get(String(n.documento_id)) : null) ?? (n.cod_municipio_prestacao as string | null) ?? null,
  }));
  const fora = semDuplicadas((importadas ?? []).map((i) => ({ ...i, empresa_id: String(i.empresa_id), numero_nfse: (i.numero_nfse as string | null) ?? null })),
    (notas ?? []).map((n) => ({ empresa_id: String(n.empresa_id), numero_nfse: (n.numero_nfse as string | null) ?? null })))
    .filter((i) => i.situacao === "autorizada" && i.valor !== null);
  const naoLidas = fora.filter((i) => !i.lida).length;
  const doAdn = fora.map((i) => ({
    ...daNota(i.empresa_id),
    valor_servico: i.valor as number | string, iss_retido: Boolean(i.iss_retido), cativ_sn: null,
    municipioIncidencia: (i.cod_municipio as string | null) ?? null,
  }));
  // histórico: o desta empresa primeiro; mês que faltar vem de outro estabelecimento (o extrato é do CNPJ básico)
  const todasLinhas = (hist ?? []) as (MesHistorico & { origem: string; empresa_id: string })[];
  const historico = todasLinhas.filter((h) => h.empresa_id === empresa.id);
  const doGrupo = meses.map((m) => historico.find((h) => h.competencia === m) ?? todasLinhas.find((h) => h.competencia === m)).filter((h): h is MesHistorico & { origem: string; empresa_id: string } => Boolean(h));
  const a = montarApuracao({
    competencia,
    notas: [...doSistema, ...doAdn],
    historico: doGrupo,
    cativEmpresa: (emp?.cativ_sn as string | null) ?? null,
    issFixo: emp?.regime_iss === "sociedade_profissionais",
    inicioAtividade: (emp?.das_inicio_atividade as string | null) ?? null,
  });
  if (naoLidas > 0) a.avisos.unshift(`${naoLidas} ${naoLidas === 1 ? "nota importada do ADN ainda não foi lida" : "notas importadas do ADN ainda não foram lidas"}: o ISS retido e o município delas podem mudar o valor.`);
  if (doAdn.length > 0) a.avisos.push(`${doAdn.length} ${doAdn.length === 1 ? "nota emitida fora do sistema (ADN) entrou" : "notas emitidas fora do sistema (ADN) entraram"} na receita do mês.`);
  const deOutro = doGrupo.filter((h) => h.empresa_id !== empresa.id).length;
  const edita = podeGerirEmpresa(perfil, empresa.id);
  const doMes = (m: string) => historico.find((h) => h.competencia === m);
  return (
    <>
      {cab(`${empresa.razao_social} · apuração de ${nomeMes(competencia)}`)}
      {erroHist && <div className="msg alerta">Rode o SQL 0031_das_historico.sql no banco para guardar o histórico.</div>}
      <form className="filtros-relatorio" method="get" style={{ marginBottom: 16 }}>
        <label>Competência<input type="month" name="c" defaultValue={competencia.slice(0, 7)} /></label>
        <button type="submit" className="secundario">Ver mês</button>
      </form>

      <section className="cartao">
        <div className="cartao-cab">
          <h2 style={{ margin: 0 }}>Prévia do DAS de {nomeMes(competencia)}</h2>
          <span className="selo na_fila">Prévia: ainda não conferida com o PGDAS-D</span>
        </div>
        <div className="grade" style={{ marginBottom: 12 }}>
          <div><span className="suave">Receita do mês ({estabs.length > 1 ? `${estabs.length} estabelecimentos, ` : ""}notas autorizadas)</span><br /><strong>{reais(a.receitaDoMes)}</strong></div>
          <div><span className="suave">RBT12{a.rbt12Origem === "proporcional" ? " (proporcional, início de atividade)" : ""}</span><br /><strong>{reais(a.rbt12)}</strong></div>
          <div><span className="suave">Fator R</span><br /><strong>{a.fatorR === null ? "sem folha completa" : pct(a.fatorR)}</strong></div>
          <div><span className="suave">Valor do DAS</span><br /><strong style={{ fontSize: 22 }}>{a.incompleto ? "histórico incompleto" : reais(a.total)}</strong></div>
        </div>
        {a.avisos.map((x) => <div key={x} className="msg alerta">{x}</div>)}
        {deOutro > 0 && <p className="suave">{deOutro} {deOutro === 1 ? "mês do histórico veio" : "meses do histórico vieram"} de outro estabelecimento do mesmo CNPJ básico.</p>}
        {a.parcelas.length === 0 ? <p className="suave">Nenhuma nota autorizada em {nomeMes(competencia)}.</p> : (
          <div className="tabela">
            <table>
              <thead><tr><th>Atividade</th><th className="num">Receita</th><th>Anexo · faixa</th><th className="num">Alíquota efetiva</th><th className="num">DAS</th></tr></thead>
              <tbody>
                {a.parcelas.map((p, i) => (
                  <tr key={i}>
                    <td>{p.descricao}
                      <details><summary className="suave">por tributo</summary>
                        <span className="suave">{p.tributos.map((t) => `${t.tributo} ${reais(t.valor)}`).join(" · ")}{p.foraDoDas.length > 0 && ` · fora do DAS: ${p.foraDoDas.map((t) => `${t.tributo} ${reais(t.valor)}`).join(", ")}`}</span>
                      </details>
                    </td>
                    <td className="num">{reais(p.receita)}</td>
                    <td>{p.anexo} · {p.faixa}ª (nominal {pct(p.nominal)}, dedução {reais(p.deduzir)})</td>
                    <td className="num">{pct(p.aliquotaEfetiva)}</td>
                    <td className="num">{a.incompleto ? "—" : reais(p.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="cartao">
        <h2>Receitas e folha dos 12 meses anteriores</h2>
        <p className="suave">Base do RBT12 (soma das receitas) e do fator R (folha com pró-labore e encargos ÷ RBT12). O jeito mais rápido é importar o extrato do PGDAS-D: cada extrato traz 20 meses anteriores e o próprio mês.</p>
        {edita ? (
          <>
            <Formulario acao={importarExtratos} className="grade" botao={<button type="submit">Importar extrato</button>}>
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <label>Extrato do PGDAS-D (PDF, pode escolher vários)<input type="file" name="extratos" accept="application/pdf,.pdf" multiple required /></label>
            </Formulario>
            <Formulario acao={salvarHistorico} botao={<button type="submit">Salvar os 12 meses</button>}>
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
          <h2>Início de atividade</h2>
          <p className="suave">Só para empresa com menos de 12 meses: o RBT12 passa a ser proporcional (receita do 1º mês × 12, depois média dos meses × 12). Deixe em branco para empresa mais antiga.</p>
          <Formulario acao={salvarInicioAtividade} className="grade" botao={<button type="submit" className="secundario">Salvar</button>}>
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <label>Data de início<input type="date" name="inicio" defaultValue={(emp?.das_inicio_atividade as string | null) ?? ""} /></label>
          </Formulario>
        </section>
      )}
    </>
  );
}
