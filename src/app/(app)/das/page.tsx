import { ehRegimeGeral, rotuloRegime } from "@/lib/empresa/regime";
import Decimal from "decimal.js";
import Link from "next/link";
import { Formulario } from "@/components/formulario";
import { eEscritorio, podeGerirEmpresa } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { mesAntes } from "@/lib/das/apuracao";
import { ATIVIDADES_2027 } from "@/lib/das/pgdas2027";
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
  const { data: naReceita } = await db.from("das_declaracao").select("operacao, numero_declaracao, guia").eq("empresa_id", empresa.id).eq("competencia", competencia)
    .eq("situacao", "ok").in("operacao", ["transmissao", "guia"]).order("criado_em", { ascending: false }).limit(5);
  const transmitida = (naReceita ?? []).find((x) => x.operacao === "transmissao");
  const comGuia = (naReceita ?? []).find((x) => x.operacao === "guia");
  const faltaHistorico = a.incompleto || a.mesesSemDado.length > 0;
  const memoria = (p: (typeof a.parcelas)[number]) =>
    `${p.tributos.map((t) => `${t.tributo} ${reais(t.valor)}`).join(" · ")}${p.foraDoDas.length > 0 ? ` · fora do DAS: ${p.foraDoDas.map((t) => `${t.tributo} ${reais(t.valor)}`).join(", ")}` : ""}`;
  return (
    <>
      <div className="cab">
        <div><h1>TEU DAS</h1><p>{empresa.razao_social} · apuração de {nomeMes(competencia)}</p></div>
        <form method="get" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="month" name="c" defaultValue={competencia.slice(0, 7)} aria-label="Competência" />
          <button type="submit" className="secundario">Ver mês</button>
        </form>
      </div>
      {erroHist && <div className="msg alerta">Rode o SQL 0031_das_historico.sql no banco para guardar o histórico.</div>}

      <div className="das-resumo">
        <div><span>Receita do mês</span><strong>{reais(a.receitaDoMes)}</strong><small>{estabs.length > 1 ? `${estabs.length} estabelecimentos` : "notas autorizadas"}</small></div>
        <div><span>RBT12</span><strong>{reais(a.rbt12)}</strong><small>{a.rbt12Origem === "proporcional" ? "proporcional (início de atividade)" : "12 meses anteriores"}</small></div>
        <div><span>Fator R</span><strong>{a.fatorR === null ? "—" : pct(a.fatorR)}</strong><small>{a.fatorR === null ? "sem folha completa" : "folha ÷ RBT12"}</small></div>
        <div className="destaque"><span>DAS do mês</span><strong>{a.incompleto ? "—" : reais(a.total)}</strong><small>{a.incompleto ? "falta histórico" : "prévia pelo TEU DAS"}</small></div>
        <div><span>Na Receita</span>
          {comGuia ? <span className="selo autorizada">DAS gerado</span> : transmitida ? <span className="selo autorizada">Transmitida</span> : <span className="selo na_fila">Não transmitida</span>}
          <small>{transmitida?.numero_declaracao ? `nº ${transmitida.numero_declaracao}` : competencia >= "2027-01-01" ? "pela API, quadro abaixo" : "até 12/2026 pelo portal"}</small>
        </div>
      </div>

      <section className="cartao">
        <div className="cartao-cab">
          <h2 style={{ margin: 0 }}>Atividades do mês</h2>
          <span className="suave">Atividade do Simples de cada serviço, a mesma que vai no PGDAS-D</span>
        </div>
        {[...a.avisos, ...(deOutro > 0 ? [`${deOutro} ${deOutro === 1 ? "mês do histórico veio" : "meses do histórico vieram"} de outro estabelecimento do mesmo CNPJ básico.`] : [])].map((x) => <div key={x} className="msg alerta">{x}</div>)}
        {a.parcelas.length === 0 ? <p className="suave">Nenhuma nota autorizada em {nomeMes(competencia)}.</p> : (
          <div className="tabela">
            <table>
              <thead><tr><th>Atividade</th><th className="num">Receita</th><th>Anexo · faixa</th><th className="num">Alíquota</th><th className="num">DAS</th></tr></thead>
              <tbody>
                {a.parcelas.map((p, i) => (
                  <tr key={i}>
                    <td>
                      <strong>{p.atividade ? `${p.atividade} · ${ATIVIDADES_2027[Number(p.atividade)] ?? "atividade do Simples"}` : "Sem atividade no cadastro"}</strong>
                      <br /><span className="suave">{p.descricao?.replace(/^(.*?)Anexo [^·]+· /, "$1").replace(/ \(1[345]\)$/, "")}</span>
                      <details><summary className="suave">por tributo</summary><span className="suave">{memoria(p)}</span></details>
                    </td>
                    <td className="num">{reais(p.receita)}</td>
                    <td>{p.anexo} · {p.faixa}ª</td>
                    <td className="num">{pct(p.aliquotaEfetiva)}</td>
                    <td className="num">{a.incompleto ? "—" : reais(p.valor)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td><strong>Total</strong></td><td className="num"><strong>{reais(a.receitaDoMes)}</strong></td><td /><td /><td className="num"><strong>{a.incompleto ? "—" : reais(a.total)}</strong></td></tr></tfoot>
            </table>
          </div>
        )}
      </section>

      <DeclararNaReceita perfil={perfil} empresa={{ id: empresa.id, cnpj: empresa.cnpj }} competencia={competencia} edita={edita} />

      <section className="cartao">
        <div className="cartao-cab">
          <h2 style={{ margin: 0 }}>Alíquota das notas de {nomeMes(proxima.competenciaNotas)}</h2>
          {guardadas.length > 0
            ? <span className="selo autorizada">Guardada: as notas já usam</span>
            : <span className="selo na_fila">Ainda não guardada</span>}
        </div>
        <div className="das-aliquotas">
          {proxima.aliquotas.map((x) => (
            <div key={x.anexoInformado}><span>Anexo {ROTULO_ANEXO(x.anexoInformado)}{x.anexoInformado === "V_fator_r" ? ` → ${x.anexo}` : ""}</span><strong>{proxima.incompleto ? "—" : pct(x.naNota)}</strong></div>
          ))}
          {edita && !proxima.incompleto && (
            <Formulario acao={usarAliquota} className="em-linha" botao={<button type="submit">{guardadas.length > 0 ? "Atualizar" : "Usar"} nas notas de {nomeMes(proxima.competenciaNotas)}</button>}>
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <input type="hidden" name="competencia" value={competencia} />
            </Formulario>
          )}
        </div>
        {proxima.avisos.map((x) => <div key={x} className="msg alerta">{x}</div>)}
        <details>
          <summary className="suave">Como foi calculada (RBT12, faixa, CBS e IBS)</summary>
          <p className="suave">
            RBT12 de {nomeMes(mesAntes(proxima.competenciaRbt12, 12))} a {nomeMes(proxima.competenciaBase)}: {reais(proxima.rbt12)}{proxima.rbt12Origem === "proporcional" ? " (proporcional)" : ""}
            {proxima.fatorR !== null && <> · fator R {pct(proxima.fatorR)}</>}. É a alíquota do período de {nomeMes(proxima.competenciaRbt12)}, que vai nas notas de {nomeMes(proxima.competenciaNotas)} (pTotTribSN).
            Sem alíquota guardada, a nota usa a do cadastro da empresa.
          </p>
          <div className="tabela">
            <table>
              <thead><tr><th>Anexo · faixa</th><th className="num">Alíquota efetiva</th><th>Parte de cada tributo</th></tr></thead>
              <tbody>
                {proxima.aliquotas.map((x) => (
                  <tr key={x.anexoInformado}>
                    <td>{x.anexo} · {x.faixa}ª (nominal {pct(x.nominal)}, dedução {reais(x.deduzir)})</td>
                    <td className="num">{pct(x.efetiva)}</td>
                    <td className="suave">{x.tributos.map((t) => `${t.tributo} ${pct(t.percentual)}`).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {proxima.aliquotas.some((x) => x.tributos.some((t) => t.tributo === "CBS" || t.tributo === "IBS")) && (
            <p className="suave">
              CBS e IBS dentro do Simples, como a Receita devolve na NFS-e (pCBSSN e pIBSSN, 2 casas):{" "}
              {proxima.aliquotas.map((x) => (["CBS", "IBS"] as const).map((nome) => {
                const t = x.tributos.find((y) => y.tributo === nome);
                return t ? `${nome} ${pct(new Decimal(t.percentual).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2))}` : null;
              }).filter(Boolean).join(" · ")).join(" | ")}.
            </p>
          )}
        </details>
      </section>

      <details className="cartao recolhido" open={faltaHistorico}>
        <summary><h2>Receitas e folha dos 12 meses</h2><span className={faltaHistorico ? "selo na_fila" : "selo autorizada"}>{faltaHistorico ? `faltam ${a.mesesSemDado.length} ${a.mesesSemDado.length === 1 ? "mês" : "meses"}` : "completo"}</span></summary>
        <p className="suave">Base do RBT12 e do fator R. O jeito mais rápido é importar o extrato do PGDAS-D: cada extrato traz 20 meses anteriores e o próprio mês.</p>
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
                          <td>{nomeMes(m)}{m === competencia && <><br /><span className="suave">mês apurado</span></>}</td>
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
            <h3>Início de atividade</h3>
            <p className="suave">Só para empresa com menos de 12 meses: o RBT12 passa a ser proporcional. Deixe em branco para empresa mais antiga.</p>
            <Formulario acao={salvarInicioAtividade} className="grade" botao={<button type="submit" className="secundario">Salvar</button>}>
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <label>Data de início<input type="date" name="inicio" defaultValue={(emp?.das_inicio_atividade as string | null) ?? ""} /></label>
            </Formulario>
          </>
        ) : (
          <div className="tabela sem-borda">
            <table>
              <thead><tr><th>Mês</th><th className="num">Receita bruta</th><th className="num">Folha</th></tr></thead>
              <tbody>{[...meses, competencia].map((m) => { const h = doMes(m); return <tr key={m}><td>{nomeMes(m)}</td><td className="num">{reais(h?.receita)}</td><td className="num">{reais(h?.folha)}</td></tr>; })}</tbody>
            </table>
          </div>
        )}
      </details>
    </>
  );
}
