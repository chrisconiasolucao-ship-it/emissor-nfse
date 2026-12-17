import { ehRegimeGeral, rotuloRegime } from "@/lib/empresa/regime";
import Decimal from "decimal.js";
import Link from "next/link";
import { Formulario } from "@/components/formulario";
import { eEscritorio, podeGerirEmpresa } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { mesAntes } from "@/lib/das/apuracao";
import { empresaAtual } from "@/lib/empresa-atual";
import { competenciaAtual } from "@/lib/importacao/repetir-mes";
import { reais } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import { carregarApuracao } from "./dados";
import { importarExtratos, preencherComNotas, salvarHistorico, salvarInicioAtividade, usarAliquota } from "./actions";
import { DeclararNaReceita } from "./declarar-receita";

export const dynamic = "force-dynamic";
// conferir, transmitir e gerar DAS esperam a resposta da Receita
export const maxDuration = 60;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]}/${c.slice(0, 4)}`;
const pct = (v: string) => `${v.replace(".", ",")}%`;
const ROTULO_ANEXO = (a: string) => (a === "V_fator_r" ? "III ou V (fator R)" : a);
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
  if (ehRegimeGeral(empresa.regime)) {
    return <>{cab(empresa.razao_social)}<div className="cartao"><p>O TEU DAS é só para empresas do Simples Nacional. Esta empresa é do {rotuloRegime(empresa.regime)} (Regime Normal): ela não paga DAS.</p></div></>;
  }
  const { data: ligado } = await supabaseAdmin().from("empresa_modulo").select("ligado").eq("empresa_id", empresa.id).eq("modulo", "das").maybeSingle();
  if (!ligado?.ligado) {
    return <>{cab(empresa.razao_social)}<div className="cartao"><p>O TEU DAS ainda não está ligado nesta empresa.{eEscritorio(perfil) && <> Ligue em <Link href={`/empresas/${empresa.id}`}>Cadastro da empresa › Módulos desta empresa</Link>.</>}</p></div></>;
  }
  const { c } = await searchParams;
  const competencia = c && /^\d{4}-\d{2}$/.test(c) ? `${c}-01` : mesAntes(competenciaAtual(), 1);
  const db = await supabaseServidor();
  const { meses, estabs, emp, historico, doGrupo, a, proxima, erroHist, guardadas } = await carregarApuracao(db, empresa, competencia);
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

      <DeclararNaReceita perfil={perfil} empresa={{ id: empresa.id, cnpj: empresa.cnpj }} competencia={competencia} edita={edita} />

      <section className="cartao">
        <div className="cartao-cab">
          <h2 style={{ margin: 0 }}>Alíquota para as notas de {nomeMes(proxima.competenciaNotas)}</h2>
          {guardadas.length > 0
            ? <span className="selo autorizada">Guardada: as notas de {nomeMes(proxima.competenciaNotas)} já usam</span>
            : <span className="selo na_fila">Prévia: ainda não guardada</span>}
        </div>
        <p className="suave">
          Calculada com o RBT12 de {nomeMes(mesAntes(proxima.competenciaRbt12, 12))} a {nomeMes(proxima.competenciaBase)} (12 meses até o mês apurado, que entra pela {proxima.receitaBaseOrigem === "historico" ? "receita do histórico" : "soma das notas"}: {reais(proxima.receitaBase)}).
          É a alíquota do período de {nomeMes(proxima.competenciaRbt12)}, usada nas notas de {nomeMes(proxima.competenciaNotas)} como percentual de tributos do Simples (pTotTribSN).
          {proxima.competenciaNotas >= "2027-01-01" && " Repartição pela tabela de 2027 (LC 214/2025), com CBS e IBS no lugar de PIS e COFINS."}
        </p>
        <div className="grade" style={{ marginBottom: 12 }}>
          <div><span className="suave">RBT12{proxima.rbt12Origem === "proporcional" ? " (proporcional)" : ""}</span><br /><strong>{reais(proxima.rbt12)}</strong></div>
          <div><span className="suave">Fator R</span><br /><strong>{proxima.fatorR === null ? "sem folha completa" : pct(proxima.fatorR)}</strong></div>
          {proxima.aliquotas.map((x) => (
            <div key={x.anexoInformado}><span className="suave">Anexo {ROTULO_ANEXO(x.anexoInformado)}{x.anexoInformado === "V_fator_r" ? ` → ${x.anexo}` : ""}</span><br /><strong style={{ fontSize: 22 }}>{proxima.incompleto ? "—" : pct(x.naNota)}</strong></div>
          ))}
        </div>
        {!proxima.incompleto && proxima.aliquotas.some((x) => x.tributos.some((t) => t.tributo === "CBS" || t.tributo === "IBS")) && (
          <div className="grade" style={{ marginBottom: 12 }}>
            {proxima.aliquotas.flatMap((x) => (["CBS", "IBS"] as const).map((nome) => {
              const t = x.tributos.find((y) => y.tributo === nome);
              if (!t) return null;
              // como a Sefin: alíquota com 2 casas (pCBSSN/pIBSSN) × receita bruta
              const p2 = new Decimal(t.percentual).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
              const em1000 = p2.mul(10).toFixed(2);
              return (
                <div key={`${x.anexoInformado}-${nome}`}>
                  <span className="suave">{nome} dentro do Simples{proxima.aliquotas.length > 1 ? ` · Anexo ${ROTULO_ANEXO(x.anexoInformado)}` : ""}</span><br />
                  <strong style={{ fontSize: 22 }}>{pct(p2.toFixed(2))}</strong><br />
                  <span className="suave">em uma nota de R$ 1.000,00: {reais(em1000)} ({nome === "CBS" ? "pCBSSN e vCBSSN" : "pIBSSN e vIBSSN"} na NFS-e)</span>
                </div>
              );
            }))}
          </div>
        )}
        {proxima.avisos.map((x) => <div key={x} className="msg alerta">{x}</div>)}
        <div className="tabela">
          <table>
            <thead><tr><th>Anexo · faixa</th><th className="num">Alíquota efetiva</th><th>Parte de cada tributo (pontos da alíquota)</th></tr></thead>
            <tbody>
              {proxima.aliquotas.map((x) => (
                <tr key={x.anexoInformado}>
                  <td>{x.anexo} · {x.faixa}ª (nominal {pct(x.nominal)}, dedução {reais(x.deduzir)})</td>
                  <td className="num">{pct(x.efetiva)}<br /><span className="suave">({reais(proxima.rbt12)} × {pct(x.nominal)} − {reais(x.deduzir)}) ÷ {reais(proxima.rbt12)}</span></td>
                  <td className="suave">{x.tributos.map((t) => `${t.tributo} ${pct(t.percentual)}`).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {guardadas.length > 0 && <p className="suave">Guardada: {guardadas.map((g) => `Anexo ${ROTULO_ANEXO(g.anexo)} ${pct(Number(g.aliquota).toFixed(2))}`).join(" · ")} (apuração de {nomeMes(String(guardadas[0]!.competencia_base))}).</p>}
        {edita && !proxima.incompleto && (
          <Formulario acao={usarAliquota} className="em-linha" botao={<button type="submit">{guardadas.length > 0 ? "Atualizar" : "Usar"} nas notas de {nomeMes(proxima.competenciaNotas)}</button>}>
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="competencia" value={competencia} />
          </Formulario>
        )}
        <p className="suave">Sem alíquota guardada para o mês, a nota usa a do cadastro da empresa. A CBS e o IBS do Simples não são enviados por nós: a Receita calcula pelas alíquotas do PGDAS-D e devolve na NFS-e autorizada (grupo gTribSN), que já aparece no DANFSe. Os valores acima são a prévia do que deve vir. Quando a API oficial da Receita sair, ela entra no lugar deste cálculo.</p>
      </section>

      <section className="cartao">
        <h2>Receitas e folha dos 12 meses anteriores e do mês apurado</h2>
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
                    {[...meses, competencia].map((m) => {
                      const h = doMes(m);
                      return (
                        <tr key={m}>
                          <td>{nomeMes(m)}{m === competencia && <><br /><span className="suave">mês apurado: entra na alíquota de {nomeMes(proxima.competenciaNotas)}</span></>}</td>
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
              <tbody>{[...meses, competencia].map((m) => { const h = doMes(m); return <tr key={m}><td>{nomeMes(m)}</td><td className="num">{reais(h?.receita)}</td><td className="num">{reais(h?.folha)}</td></tr>; })}</tbody>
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
