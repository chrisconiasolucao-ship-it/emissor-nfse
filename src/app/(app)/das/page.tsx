import Decimal from "decimal.js";
import Link from "next/link";
import { Formulario } from "@/components/formulario";
import { podeGerirEmpresa } from "@/lib/auth/permissoes";
import { INICIO_JANELA_NOVA, mesAntes } from "@/lib/das/apuracao";
import { ATIVIDADES_2027 } from "@/lib/das/pgdas2027";
import { reais } from "@/lib/money";
import { supabaseServidor } from "@/lib/supabase/server";
import { carregarApuracao } from "./dados";
import { salvarFolhaDoMes, usarAliquota } from "./actions";
import { CabecalhoDas } from "./cabecalho";
import { campo, competenciaDaTela, contextoDas, hrefDas, mesFechado, nomeMes } from "./contexto";
import { DeclararNaReceita } from "./declarar-receita";

export const dynamic = "force-dynamic";
// conferir, transmitir e gerar DAS esperam a resposta da Receita
export const maxDuration = 60;

const pct = (v: string) => `${v.replace(".", ",")}%`;
const ROTULO_ANEXO = (a: string) => (a === "V_fator_r" ? "III ou V (fator R)" : a);

/** TEU DAS, tela Apuração: só o movimento do mês. Credencial e histórico dos 12 meses ficam em ./configuracoes. */
export default async function Das({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { perfil, empresa, bloqueio } = await contextoDas();
  if (!empresa || bloqueio) {
    return <><div className="cab"><div><h1>TEU DAS</h1><p>{empresa?.razao_social ?? "Apuração do Simples Nacional a partir das notas emitidas."}</p></div></div><div className="cartao"><p>{bloqueio}</p></div></>;
  }
  const competencia = competenciaDaTela((await searchParams).c);
  const db = await supabaseServidor();
  const { estabs, mesApurado, a, proxima, erroHist, guardadas } = await carregarApuracao(db, empresa, competencia);
  const edita = podeGerirEmpresa(perfil, empresa.id);
  const { data: naReceita } = await db.from("das_declaracao").select("operacao, numero_declaracao, guia").eq("empresa_id", empresa.id).eq("competencia", competencia)
    .eq("situacao", "ok").in("operacao", ["transmissao", "guia"]).order("criado_em", { ascending: false }).limit(5);
  const transmitida = (naReceita ?? []).find((x) => x.operacao === "transmissao");
  const comGuia = (naReceita ?? []).find((x) => x.operacao === "guia");
  const faltaHistorico = a.incompleto || a.mesesSemDado.length > 0;
  const memoria = (p: (typeof a.parcelas)[number]) =>
    `${p.tributos.map((t) => `${t.tributo} ${reais(t.valor)}`).join(" · ")}${p.foraDoDas.length > 0 ? ` · fora do DAS: ${p.foraDoDas.map((t) => `${t.tributo} ${reais(t.valor)}`).join(", ")}` : ""}`;
  return (
    <>
      <CabecalhoDas tela="apuracao" razaoSocial={empresa.razao_social} competencia={competencia} />
      {erroHist && <div className="msg alerta">Rode o SQL 0031_das_historico.sql no banco para guardar o histórico.</div>}

      <div className="das-resumo">
        <div><span>Receita do mês</span><strong>{reais(a.receitaDoMes)}</strong><small>{estabs.length > 1 ? `${estabs.length} estabelecimentos` : "notas autorizadas"}</small></div>
        <div><span>RBT12</span><strong>{reais(a.rbt12)}</strong><small>{a.rbt12Origem === "proporcional" ? "proporcional (início de atividade)" : competencia >= INICIO_JANELA_NOVA ? "12 meses antes do mês anterior" : "12 meses anteriores"}</small></div>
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
        {a.avisos.map((x) => <div key={x} className="msg alerta">{x}</div>)}
        {faltaHistorico && <p><Link className="botao secundario" href={hrefDas("configuracoes", competencia)}>Completar receitas e folhas anteriores</Link></p>}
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

      <section className="cartao">
        <div className="cartao-cab">
          <h2 style={{ margin: 0 }}>Folha de {nomeMes(competencia)}</h2>
          <span className="suave">Salários, pró-labore e encargos do mês, para o fator R</span>
        </div>
        {!mesFechado(competencia) ? <p className="suave">A folha deste mês entra depois que ele fechar.</p> : edita ? (
          <Formulario acao={salvarFolhaDoMes} className="grade" botao={<button type="submit" className="secundario">Salvar folha do mês</button>}>
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="competencia" value={competencia} />
            <label>Folha do mês (R$)<input key={competencia} name="folha" inputMode="decimal" defaultValue={campo(mesApurado?.folha)} placeholder="0,00" required /></label>
          </Formulario>
        ) : <p><strong>{mesApurado?.folha == null ? "Não informada" : reais(mesApurado.folha)}</strong></p>}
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
            {proxima.fatorR !== null && <> · fator R {pct(proxima.fatorR)}</>}. {proxima.competenciaNotas >= INICIO_JANELA_NOVA
              ? <>Pela regra nova do RBT12 (12 meses antes do mês anterior, a partir de 03/2027), é a própria alíquota do período de {nomeMes(proxima.competenciaNotas)}, que vai nas notas desse mês (pTotTribSN).</>
              : <>É a alíquota do período de {nomeMes(proxima.competenciaRbt12)}, que vai nas notas de {nomeMes(proxima.competenciaNotas)} (pTotTribSN).</>}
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
    </>
  );
}
