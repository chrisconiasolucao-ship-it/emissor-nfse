import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { eEscritorio, podeGerirEmpresa, temModulo } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { catalogo } from "@/lib/catalogo";
import { empresaAtual } from "@/lib/empresa-atual";
import { opSimpNacDoRegime, rotuloRegime } from "@/lib/empresa/regime";
import { INICIO_IBSCBS_SIMPLES_BR, TEXTO_FALTA } from "@/lib/empresa/simples2027";
import { lerPendenciasSimples, type EmpresaPendente } from "@/lib/empresa/simples2027-ler";
import { codigoServico, documento } from "@/lib/formato";
import { competenciaAtual } from "@/lib/importacao/repetir-mes";
import { supabaseServidor } from "@/lib/supabase/server";
import { todas } from "@/lib/supabase/todas";
import { salvarAtividadeSimples } from "../empresas/actions";

export const metadata = { title: "Simples 2027 · Teu Emissor" };

/** Primeiro dia do mês, dois meses antes da competência atual. */
function doisMesesAntes(atual: string): string {
  const [a, m] = atual.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(a, m - 3, 1)).toISOString().slice(0, 10);
}

/**
 * O que falta no cadastro das empresas do Simples para o IBS/CBS (pedido do José, 26/12/2026): a lista fica até
 * todos preencherem. Não fica no menu (José, 26/12/2026): abre pelo aviso do painel. Escritório sem empresa aberta vê todas; com empresa aberta (ou cliente), só ela.
 */
export default async function Simples2027() {
  const perfil = await perfilAtual();
  if (!temModulo(perfil, "emissor")) redirect("/inicio");
  const escritorio = eEscritorio(perfil);
  const empresa = await empresaAtual(perfil);
  if (!escritorio && !empresa) redirect("/painel");
  const db = await supabaseServidor();
  const { total, pendentes } = await lerPendenciasSimples(db, empresa?.id ?? null);
  // quem está emitindo vem primeiro: é quem sente se faltar
  const emitindo = new Set<string>();
  if (!empresa && pendentes.length) {
    const notas = await todas<{ empresa_id: string }>((a, b) => db.from("nota").select("empresa_id").eq("situacao", "autorizada")
      .gte("competencia", doisMesesAntes(competenciaAtual())).order("id").range(a, b));
    for (const n of notas) emitindo.add(n.empresa_id);
  }
  const primeiras = empresa ? pendentes : pendentes.filter((e) => emitindo.has(e.id));
  const outras = empresa ? [] : pendentes.filter((e) => !emitindo.has(e.id));
  const foraDoSimples = empresa !== null && opSimpNacDoRegime(empresa.regime) !== 3;

  const tabela = (lista: EmpresaPendente[]) => (
    <div className="tabela sem-borda">
      <table className="simples-2027">
        <thead><tr><th>Empresa</th><th>Atividade do Simples</th><th>Serviços</th></tr></thead>
        <tbody>
          {lista.map((e) => (
            <tr key={e.id}>
              <td><strong>{e.razao_social}</strong><span className="suave">{documento(e.cnpj)} · {rotuloRegime(e.regime)}</span></td>
              <td>
                {!e.pendencia.faltaAtividade ? <span className="selo autorizada">Preenchida</span>
                  : podeGerirEmpresa(perfil, e.id) ? (
                    <Formulario acao={salvarAtividadeSimples} className="atividade-simples" botao={<button type="submit" className="mini">Salvar</button>}>
                      <input type="hidden" name="empresa_id" value={e.id} />
                      <select name="cativ_sn" defaultValue="" required aria-label={`Atividade do Simples de ${e.razao_social}`}>
                        <option value="">Escolha…</option>
                        {catalogo.rtcAtividadeSn.map(([codigo, anexo, descricao]) => <option key={codigo} value={codigo}>{codigo} · Anexo {anexo} · {descricao}</option>)}
                      </select>
                    </Formulario>
                  ) : <><span className="selo alerta">Falta</span><span className="suave">Quem preenche é o escritório.</span></>}
              </td>
              <td>
                {e.pendencia.servicos.length === 0 ? <span className="suave">Nada a preencher.</span> : (
                  <ul className="servicos-simples">
                    {e.pendencia.servicos.map(({ servico: s, falta }) => {
                      const para = `/servicos?editar=${s.id}`;
                      const conteudo = { className: "botao mini secundario", "aria-label": `Preencher o serviço ${s.nome || s.descricao.slice(0, 60)}` };
                      return (
                        <li key={s.id}>
                          <span><b>{s.nome || s.descricao.slice(0, 60)}</b> <span className="codigo">{codigoServico(s.codigo_tributacao_nacional)}</span><span className="suave">{TEXTO_FALTA[falta]}</span></span>
                          {/* rota que grava cookie (abre a empresa): link comum, sem prefetch */}
                          {escritorio ? <a {...conteudo} href={`/api/empresa-atual?id=${e.id}&para=${encodeURIComponent(para)}`}>Preencher</a> : <Link {...conteudo} href={para}>Preencher</Link>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <div className="cab">
        <div>
          <h1>Simples 2027</h1>
          <p>{empresa ? `${empresa.razao_social} · ` : ""}o que falta no cadastro para o IBS e a CBS</p>
        </div>
        <div className="acoes">
          <Link className="botao secundario" href="/ajuda#simples-2027">Ver o passo a passo</Link>
          {escritorio && empresa && <a className="botao secundario" href="/api/empresa-atual?para=/simples-2027">Ver todas as empresas</a>}
        </div>
      </div>

      {foraDoSimples ? (
        <div className="cartao"><p style={{ margin: 0 }}>Esta tela é só para ME e EPP do Simples Nacional. Esta empresa ({rotuloRegime(empresa.regime)}) não precisa preencher nada aqui.</p></div>
      ) : (
        <>
          <div className="cartao">
            <p style={{ margin: 0 }}>A partir de <strong>{INICIO_IBSCBS_SIMPLES_BR}</strong>, a nota das empresas do Simples (ME e EPP) precisa levar o IBS e a CBS. Para isso, o cadastro precisa da <strong>atividade do Simples</strong> na empresa e da <strong>classificação</strong> e do <strong>indicador da operação</strong> nos serviços. Até lá, as notas saem normalmente. Na dúvida sobre um código, confira com o contador da empresa.</p>
          </div>
          {pendentes.length === 0 ? (
            <div className="msg ok" role="status">{empresa ? "Tudo certo: o cadastro desta empresa está completo." : total === 0 ? "Nenhuma empresa do Simples (ME ou EPP) ativa." : `Tudo certo: as ${total} empresas do Simples estão com o cadastro completo.`}</div>
          ) : (
            <>
              {!empresa && <p className="suave" style={{ margin: 0 }}><b>{pendentes.length}</b> de {total} empresas do Simples com cadastro incompleto. O que for resolvido sai da lista.</p>}
              {primeiras.length > 0 && (
                <section className="cartao lista-cadastro" aria-labelledby="t-primeiras">
                  <div className="cartao-cab busca-linha" style={{ margin: 0 }}><h2 id="t-primeiras" style={{ margin: 0 }}>{empresa ? "O que falta" : `Comece por estas: emitiram nota nos últimos meses (${primeiras.length})`}</h2></div>
                  {tabela(primeiras)}
                </section>
              )}
              {outras.length > 0 && (
                <section className="cartao lista-cadastro" aria-labelledby="t-outras">
                  <div className="cartao-cab busca-linha" style={{ margin: 0 }}><h2 id="t-outras" style={{ margin: 0 }}>Outras empresas do Simples ({outras.length})</h2><span className="suave dir">sem nota emitida pelo sistema nos últimos meses</span></div>
                  {tabela(outras)}
                </section>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
