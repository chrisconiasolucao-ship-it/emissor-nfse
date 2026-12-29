import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { Janela } from "@/components/janela";
import { BarraLote, MarcarTodas } from "@/components/marcar-notas";
import { podeEmitir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { empresaAtual } from "@/lib/empresa-atual";
import { codigoServico, documento } from "@/lib/formato";
import { competenciaAtual, mesAnterior, notasParaRepetir } from "@/lib/importacao/repetir-mes";
import { reais } from "@/lib/money";
import { exigeObra, obraDaLinha } from "@/lib/nfse/obra";
import { IbsCbsDoServicoEscolhido } from "@/components/campos-ibscbs-nota";
import { ibsCbsParaTela, levaIbsCbs, servicoIbsCbs, type ServicoLista } from "@/lib/nfse/ibscbs-nota";
import { CamposObra } from "@/components/campos-obra";
import { descontoTela, EXEMPLO_RETENCAO, percentuaisDaLinha, ROTULO_RETENCAO, TRIBUTOS_RETIDOS } from "@/lib/nfse/retencoes";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import { textoAgenda } from "@/lib/recorrentes/agenda";
import { EscolherNotas } from "./escolher";
import { apagarRascunhoRepetido, emitirOuAgendarLote, repetirMesAnterior, salvarRascunhoRapido } from "../actions";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]} de ${c.slice(0, 4)}`;
const curto = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;
const ROTULO: Record<string, string> = { na_fila: "Na fila", enviando: "Enviando", autorizada: "Autorizada", rejeitada: "Rejeitada", cancelada: "Cancelada", substituida: "Substituída" };

/**
 * Repetir o mês anterior (pedido do José, 30/11/2026). Passo 1: escolher, entre as notas do mês anterior
 * (emitidas aqui e importadas do ADN, sem canceladas/substituídas), quais repetir. Passo 2: os rascunhos
 * "a conferir" do mês novo, cada um editável numa janela ou apagável, e a emissão (em lote ou uma a uma),
 * sempre com confirmação. Nada é enviado à Receita sem a pessoa mandar.
 */
export default async function RepetirMes({ searchParams }: { searchParams: Promise<{ para?: string; editar?: string; apagar?: string; agendar?: string }> }) {
  const perfil = await perfilAtual();
  const empresa = await empresaAtual(perfil);
  if (!empresa) redirect("/empresas");
  const busca = await searchParams;
  const para = busca.para && /^\d{4}-\d{2}$/.test(busca.para) ? `${busca.para}-01` : competenciaAtual();
  const de = mesAnterior(para);
  // aberto por "Repetir mês anterior e agendar" (pedido do José, 04/12/2026): só rascunho, editar e Agendar, sem Emitir
  const modoAgendar = busca.agendar === "1";
  const aqui = `/notas/repetir?para=${para.slice(0, 7)}${modoAgendar ? "&agendar=1" : ""}`;
  const pode = podeEmitir(perfil, empresa.id);

  const db = await supabaseServidor();
  const [candidatas, { data: doMes }, { data: emp }] = await Promise.all([
    notasParaRepetir(supabaseAdmin(), empresa.id, para),
    db.from("nota")
      .select("id, situacao, descricao, valor_servico, codigo_tributacao_nacional, iss_retido, valor_liquido, motivo_rejeicao, numero_nfse, criado_em, recorrencia_id, tomador:tomador(nome, documento)")
      .eq("empresa_id", empresa.id).eq("competencia", para).eq("origem", "repeticao").order("criado_em"),
    db.from("empresa").select("regime_iss, regime").eq("id", empresa.id).single(),
  ]);
  const notas = (doMes ?? []).map((n) => ({ ...n, tomador: n.tomador as unknown as { nome: string; documento: string } | null }));
  const aConferir = notas.filter((n) => n.situacao === "rascunho" || n.situacao === "rejeitada");
  const enviadas = notas.filter((n) => n.situacao !== "rascunho" && n.situacao !== "rejeitada");
  const livres = candidatas.filter((c) => !c.jaRepetida && !c.impedimento);
  const issFixo = emp?.regime_iss === "sociedade_profissionais";
  // rascunhos já agendados (Notas agendadas, 0035): mostram quando vão para a Receita
  const idsRec = aConferir.map((n) => n.recorrencia_id).filter(Boolean) as string[];
  const { data: recs } = idsRec.length
    ? await db.from("nota_recorrente").select("id, dia, hora, proxima_em, ativa").eq("empresa_id", empresa.id).in("id", idsRec)
    : { data: [] as { id: string; dia: number; hora: string; proxima_em: string | null; ativa: boolean }[] };
  const agenda = new Map((recs ?? []).map((r) => [String(r.id), r]));

  // confirmação de apagar (?apagar=<id>): janela com formulário próprio, fora do formulário de emitir
  const apagando = busca.apagar && pode ? aConferir.find((n) => n.id === busca.apagar && n.situacao === "rascunho") ?? null : null;

  // janela de edição rápida (?editar=<id>)
  let edicao: null | { nota: Record<string, unknown>; ibscbs: Awaited<ReturnType<typeof ibsCbsParaTela>> | null; tomadores: { id: string; nome: string; documento: string }[]; servicos: ServicoLista[] } = null;
  if (busca.editar && pode) {
    const [{ data: nota }, { data: tomadores }, { data: servicos }] = await Promise.all([
      db.from("nota").select("*").eq("empresa_id", empresa.id).eq("id", busca.editar).in("situacao", ["rascunho", "rejeitada"]).maybeSingle(),
      db.from("tomador").select("id, nome, documento").eq("empresa_id", empresa.id).order("nome").limit(2000),
      db.from("servico").select("id, nome, descricao, codigo_tributacao_nacional, codigo_nbs, cclasstrib, cind_op").eq("empresa_id", empresa.id).eq("ativo", true).order("nome", { nullsFirst: false }).order("descricao").limit(500),
    ]);
    if (nota) edicao = { nota, ibscbs: levaIbsCbs(emp?.regime) ? await ibsCbsParaTela(db, nota, emp?.regime) : null, tomadores: tomadores ?? [], servicos: servicos ?? [] };
  }

  return (
    <>
      <div className="cab">
        <div>
          <h1>{modoAgendar ? "Repetir mês anterior e agendar" : "Repetir mês anterior"}</h1>
          <p>{empresa.razao_social} · notas de {nomeMes(de)} viram rascunhos em {nomeMes(para)}. {modoAgendar ? "Confira, edite e agende: elas saem sozinhas todo mês." : "Nada é emitido sem você mandar."}</p>
        </div>
        <form method="get" className="acoes" style={{ alignItems: "end" }}>
          {modoAgendar && <input type="hidden" name="agendar" value="1" />}
          <label>Competência nova<input type="month" name="para" defaultValue={para.slice(0, 7)} required /></label>
          <button type="submit" className="secundario">Trocar</button>
        </form>
      </div>

      {!pode && <p className="msg alerta">Seu acesso a esta empresa é só de consulta: não dá para criar nem emitir notas.</p>}

      <section className="cartao" aria-labelledby="t-escolher">
        <div className="cartao-cab">
          <h2 id="t-escolher" style={{ margin: 0 }}>1. Escolher as notas de {curto(de)}</h2>
          <span className="suave">Emitidas aqui e importadas do ADN. Canceladas e substituídas não aparecem.</span>
        </div>
        {candidatas.length === 0 ? (
          <p className="suave" style={{ margin: 0 }}>Nenhuma nota autorizada em {curto(de)}. Se a empresa emitiu por outro sistema, busque as notas no ADN em <Link href="/importar">Importar</Link> e volte aqui.</p>
        ) : (
          <Formulario acao={repetirMesAnterior} botao={false}>
            {modoAgendar && <input type="hidden" name="agendar" value="1" />}
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="competencia" value={para.slice(0, 7)} />
            <EscolherNotas
              mes={curto(para)}
              linhas={candidatas.map((c) => ({
                chave: c.chave,
                tomadorNome: c.tomadorNome,
                tomadorDocumento: c.tomadorDocumento ? documento(c.tomadorDocumento) : "",
                servico: c.codigoTributacaoNacional ? codigoServico(c.codigoTributacaoNacional) : "",
                descricao: c.descricao,
                valor: Number(c.valor) || 0,
                valorTexto: reais(c.valor),
                origemSistema: c.origem === "sistema",
                origemTexto: c.origem === "sistema" ? `emitida aqui${c.numero ? ` nº ${c.numero}` : ""}` : `ADN${c.numero ? ` nº ${c.numero}` : ""}`,
                jaRepetida: c.jaRepetida,
                impedimento: c.impedimento,
                bloqueada: c.jaRepetida || Boolean(c.impedimento) || !pode,
              }))}
            />
            {pode && livres.length > 0 && <BarraLote nome="chave" total={livres.length} botao={{ um: `Criar 1 rascunho em ${curto(para)}`, varios: `Criar {n} rascunhos em ${curto(para)}` }} />}
            {livres.length === 0 && <p className="suave largo" style={{ margin: "8px 0 0" }}>Todas as notas de {curto(de)} já foram repetidas ou não podem ser repetidas.</p>}
          </Formulario>
        )}
      </section>

      <section className="cartao" aria-labelledby="t-conferir" style={{ marginTop: 18 }}>
        <div className="cartao-cab">
          <h2 id="t-conferir" style={{ margin: 0 }}>2. {modoAgendar ? "Conferir e agendar" : "Conferir e emitir"} em {curto(para)}</h2>
          <span className="suave">Edite ou apague o que precisar. Marque e emita todas de uma vez ou uma a uma.</span>
        </div>
        {aConferir.length === 0 ? (
          <p className="suave" style={{ margin: 0 }}>{enviadas.length > 0 ? "Nenhum rascunho esperando. As notas repetidas já foram enviadas." : "Nenhum rascunho ainda. Escolha as notas no passo 1."}</p>
        ) : (
          <Formulario acao={emitirOuAgendarLote} botao={false}>
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="para" value={para.slice(0, 7)} />
            <div className="tabela largo">
              <table>
                <thead><tr><th style={{ width: 36 }}>{pode && <MarcarTodas nome="nota" />}</th><th>Tomador</th><th>Serviço</th><th>Descrição</th><th className="num">Valor</th><th>Situação</th><th><span className="so-leitor">Ações</span></th></tr></thead>
                <tbody>
                  {aConferir.map((n) => (
                    <tr key={n.id} className={n.situacao === "rejeitada" ? "com-erro" : undefined}>
                      <td><input type="checkbox" name="nota" value={n.id} disabled={!pode} aria-label={`Emitir ${n.tomador?.nome ?? "nota"}`} /></td>
                      <td>
                        <strong>{n.tomador?.nome ?? "—"}</strong>
                        <span className="suave">{n.tomador?.documento ? documento(n.tomador.documento) : ""}</span>
                      </td>
                      <td className="nowrap">{codigoServico(n.codigo_tributacao_nacional)}</td>
                      <td>
                        <span style={{ whiteSpace: "pre-line" }}>{n.descricao}</span>
                        {n.iss_retido && <span className="suave" style={{ display: "block" }}>ISS retido pelo tomador</span>}
                        {n.motivo_rejeicao && <span className="suave" style={{ color: "var(--erro)", display: "block" }}>{n.motivo_rejeicao}</span>}
                      </td>
                      <td className="num"><b>{reais(n.valor_servico)}</b>{n.valor_liquido != null && String(n.valor_liquido) !== String(n.valor_servico) && <span className="suave">líquido {reais(n.valor_liquido)}</span>}</td>
                      <td>
                        {(() => {
                          const ag = n.recorrencia_id ? agenda.get(String(n.recorrencia_id)) : undefined;
                          if (ag && n.situacao === "rascunho") {
                            return <><span className="selo na_fila">Agendada</span><span className="suave" style={{ display: "block" }}>todo mês, {textoAgenda(ag.dia, ag.hora)}</span></>;
                          }
                          return <span className={`selo ${n.situacao === "rejeitada" ? "rejeitada" : "alerta"}`}>{n.situacao === "rejeitada" ? "Rejeitada" : "A conferir"}</span>;
                        })()}
                      </td>
                      <td className="num nowrap">
                        {pode && <>
                          <Link className="botao mini secundario" href={`${aqui}&editar=${n.id}`} scroll={false}>Editar</Link>{" "}
                          {n.situacao === "rascunho" && <Link className="botao mini secundario" href={`${aqui}&apagar=${n.id}`} scroll={false}>Apagar</Link>}
                        </>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pode && !modoAgendar && (
              <BarraLote
                nome="nota"
                total={aConferir.length}
                botao={{ um: "Emitir 1 nota", varios: "Emitir {n} notas" }}
                confirmar={{ um: "1 nota vai para a Receita agora. Conferiu tudo?", varios: "{n} notas vão para a Receita agora. Conferiu tudo?" }}
              />
            )}
            {pode && (
              <div className="agendar-lote largo">
                <div>
                  <h3 style={{ margin: 0 }}>{modoAgendar ? "Agendar as marcadas para todo mês" : "Ou agendar as marcadas para todo mês"}</h3>
                  <p className="suave" style={{ margin: "4px 0 0" }}>
                    Cada nota marcada sai sozinha no dia e horário abaixo (horário de Brasília), a partir do primeiro mês escolhido, com os mesmos dados.
                    Se as notas deste mês já foram emitidas, escolha o mês seguinte como primeiro mês.
                    Dica: escreva {"{mes}"} na descrição para sair o mês certo (ex.: Honorários de {"{mes}"}).
                  </p>
                </div>
                <div className="acoes" style={{ alignItems: "end", flexWrap: "wrap" }}>
                  <label>Dia do mês<input name="dia" type="number" min={1} max={31} defaultValue={10} style={{ width: 90 }} /></label>
                  <label>Horário<input name="hora" type="time" defaultValue="08:00" /></label>
                  <label>Primeiro mês<input name="inicio" type="month" defaultValue={para.slice(0, 7)} min={para.slice(0, 7)} required /></label>
                  <label>Último mês (opcional)<input name="fim" type="month" /></label>
                  <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input name="enviar_email" type="checkbox" defaultChecked /> Mandar por e-mail ao cliente</label>
                  <button type="submit" name="acao" value="agendar">Agendar</button>
                </div>
              </div>
            )}
          </Formulario>
        )}
        {enviadas.length > 0 && (
          <p className="suave" style={{ margin: "12px 0 0" }}>
            Já enviadas desta repetição: {Object.entries(enviadas.reduce<Record<string, number>>((a, n) => ({ ...a, [n.situacao]: (a[n.situacao] ?? 0) + 1 }), {})).map(([s, q]) => `${q} ${(ROTULO[s] ?? s).toLowerCase()}`).join(", ")}.{" "}
            <Link href={`/notas?de=${para.slice(0, 7)}&ate=${para.slice(0, 7)}`}>Ver nas notas</Link>
          </p>
        )}
      </section>

      {apagando && (
        <Janela titulo="Apagar rascunho" fechar={aqui}>
          <p style={{ margin: 0 }}>Apagar o rascunho de <b>{apagando.tomador?.nome ?? "nota"}</b> de {reais(apagando.valor_servico)}? Ele sai da lista e não vai para a Receita.</p>
          <form action={apagarRascunhoRepetido} className="acoes">
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="id" value={apagando.id} />
            <input type="hidden" name="para" value={para.slice(0, 7)} />
            {modoAgendar && <input type="hidden" name="agendar" value="1" />}
            <button type="submit">Sim, apagar</button>
            <Link className="botao secundario" href={aqui} replace scroll={false}>Cancelar</Link>
          </form>
        </Janela>
      )}

      {edicao && (() => {
        const n = edicao.nota;
        const pct = percentuaisDaLinha(n);
        const tomadorId = String(n.tomador_id ?? "");
        const temTomador = edicao.tomadores.some((t) => t.id === tomadorId);
        return (
          <Janela titulo="Editar nota" fechar={aqui}>
            <Formulario acao={salvarRascunhoRapido} className="grade" aoConcluir={aqui}
              botao={<>
                <button type="submit" name="acao" value="salvar">Salvar nota</button>
                {!modoAgendar && <button type="submit" name="acao" value="emitir" className="secundario">Salvar e emitir</button>}
                <Link className="botao secundario" href={aqui} replace scroll={false}>Cancelar</Link>
              </>}>
              <input type="hidden" name="id" value={String(n.id)} />
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <label className="largo">Cliente (tomador)
                <select name="tomador_id" defaultValue={tomadorId} required>
                  {!temTomador && <option value="">Escolha o tomador</option>}
                  {edicao.tomadores.map((t) => <option key={t.id} value={t.id}>{t.nome} · {documento(t.documento)}</option>)}
                </select>
              </label>
              <label>Serviço
                <select name="servico_id" defaultValue="manter">
                  <option value="manter">Manter {codigoServico(String(n.codigo_tributacao_nacional ?? ""))}</option>
                  {edicao.servicos.map((s) => <option key={s.id} value={s.id}>{codigoServico(s.codigo_tributacao_nacional)} · {s.nome || s.descricao.slice(0, 60)}</option>)}
                </select>
              </label>
              {edicao.ibscbs && <IbsCbsDoServicoEscolhido servicos={edicao.servicos.map(servicoIbsCbs)}
                atual={{ codigo: String(n.codigo_tributacao_nacional ?? ""), nbs: String(n.codigo_nbs ?? ""), dados: { valores: edicao.ibscbs, servico: edicao.servicos.filter((s) => s.id === n.servico_id).map(servicoIbsCbs)[0] ?? null } }} />}
              <label>Competência<input type="month" name="competencia" defaultValue={String(n.competencia ?? para).slice(0, 7)} required /></label>
              <label>Valor (R$)<input name="valor" defaultValue={String(n.valor_servico ?? "").replace(".", ",")} required inputMode="decimal" /></label>
              <label>Desconto incondicional (R$)<input name="desconto_incondicionado" defaultValue={descontoTela(n.desconto_incondicionado)} inputMode="decimal" placeholder="0,00" /></label>
              <label>Desconto condicional (R$)<input name="desconto_condicionado" defaultValue={descontoTela(n.desconto_condicionado)} inputMode="decimal" placeholder="0,00" /></label>
              <label className="largo">Descrição do serviço<textarea name="descricao" defaultValue={String(n.descricao ?? "")} required maxLength={2000} /></label>
              {(exigeObra(String(n.codigo_tributacao_nacional ?? "")) || edicao.servicos.some((s) => exigeObra(s.codigo_tributacao_nacional))) && <details className="largo" open={exigeObra(String(n.codigo_tributacao_nacional ?? ""))}>
                <summary>Dados da obra (só para serviço de obra, ex.: 07.02)</summary>
                <div className="grade" style={{ marginTop: 10 }}><CamposObra obra={obraDaLinha(n.obra)} /></div>
              </details>}
              <details className="largo" open={Boolean(n.iss_retido) || TRIBUTOS_RETIDOS.some((t) => pct[t])}>
                <summary>ISS retido e retenções</summary>
                <div className="grade" style={{ marginTop: 10 }}>
                  {issFixo ? (
                    <p className="msg alerta largo" style={{ margin: 0 }}>ISS fixo (sociedade de profissionais): o tomador não retém ISS.</p>
                  ) : (
                    <>
                      <label>ISS retido pelo tomador<input name="iss_retido" type="checkbox" defaultChecked={Boolean(n.iss_retido)} /></label>
                      <label>Alíquota ISS (%) se retido<input name="aliquota_iss" defaultValue={n.aliquota_iss == null ? "" : String(n.aliquota_iss).replace(".", ",")} inputMode="decimal" /></label>
                    </>
                  )}
                  {TRIBUTOS_RETIDOS.map((t) => (
                    <label key={t}>{ROTULO_RETENCAO[t]} (%)<input name={`ret_${t}`} defaultValue={pct[t] ? pct[t]!.replace(".", ",") : ""} inputMode="decimal" placeholder={`ex.: ${EXEMPLO_RETENCAO[t]}`} /></label>
                  ))}
                </div>
              </details>
              <p className="suave largo" style={{ margin: 0 }}>Precisa mudar endereço do tomador ou município? <Link href={`/notas/nova?editar=${String(n.id)}`}>Abrir a nota completa</Link>.</p>
            </Formulario>
          </Janela>
        );
      })()}
    </>
  );
}
