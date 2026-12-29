import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { Janela } from "@/components/janela";
import { eEscritorio, podeEmitir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { empresaAtual } from "@/lib/empresa-atual";
import { codigoServico, documento } from "@/lib/formato";
import { reais } from "@/lib/money";
import { exigeObra, obraDaLinha } from "@/lib/nfse/obra";
import { IbsCbsDoServicoEscolhido } from "@/components/campos-ibscbs-nota";
import { ibsCbsParaTela, levaIbsCbs, servicoIbsCbs, type ServicoLista } from "@/lib/nfse/ibscbs-nota";
import { CamposObra } from "@/components/campos-obra";
import { descontoTela, EXEMPLO_RETENCAO, percentuaisDaLinha, ROTULO_RETENCAO, TRIBUTOS_RETIDOS } from "@/lib/nfse/retencoes";
import { competenciaDe, somarMeses, textoAgenda } from "@/lib/recorrentes/agenda";
import { situacaoAgendamento } from "@/lib/recorrentes/situacao";
import { supabaseServidor } from "@/lib/supabase/server";
import { EnviarBoletos } from "@/components/enviar-boletos";
import { COLUNAS_BOLETO, type BoletoLinha } from "@/lib/boletos/guardar";
import { descartarBoleto, esperarBoleto } from "../boletos/actions";
import { boletosParaConferir, PainelBoletos } from "../boletos/painel";
import { EscolherEmpresaAgendar } from "./escolher-empresa";
import { emitirAgora, excluirRecorrencia, pausarOuRetomar, salvarRecorrencia } from "./actions";

export const dynamic = "force-dynamic";

const ROTULO: Record<string, string> = { rascunho: "Rascunho", na_fila: "Na fila", enviando: "Enviando", autorizada: "Autorizada", rejeitada: "Rejeitada", cancelada: "Cancelada", substituida: "Substituída" };
const mes = (c: string | null) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : "—");
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");

type Rec = Record<string, unknown> & {
  id: string; dia: number; hora: string; inicio: string; fim: string | null; ativa: boolean; enviar_email: boolean; esperar_boleto?: boolean; proxima_em: string | null;
  valor_servico: string; descricao: string; codigo_tributacao_nacional: string; ultima_competencia: string | null; ultimo_erro: string | null; ultimo_erro_em: string | null;
  tomador_id: string; servico_id: string | null; iss_retido: boolean; aliquota_iss: string | null;
  tomador: { nome: string; documento: string; email: string | null } | null;
};

/**
 * Notas agendadas da empresa aberta (pedido do José, 04/12/2026): cada recorrência gera sozinha a nota do mês no
 * dia e hora marcados (horário de Brasília) e, autorizada, manda por e-mail ao tomador. Valor fixo; a competência é
 * o mês do dia da emissão.
 */
export default async function Agendadas({ searchParams }: { searchParams: Promise<{ nova?: string; editar?: string; excluir?: string; agora?: string; detalhes?: string; boletos?: string }> }) {
  const perfil = await perfilAtual();
  const empresa = await empresaAtual(perfil);
  if (!empresa) {
    // escritório sem empresa aberta: escolher a empresa aqui mesmo (antes voltava ao acompanhamento e confundia)
    if (!eEscritorio(perfil)) redirect("/painel");
    return (
      <>
        <div className="cab"><div><h1>Agendar notas</h1><p>Escolha a empresa para agendar as notas dela.</p></div>
          <div className="acoes"><Link className="botao secundario" href="/agendadas/acompanhar">Acompanhar todas as empresas</Link></div>
        </div>
        <EscolherEmpresaAgendar />
      </>
    );
  }
  const busca = await searchParams;
  const pode = podeEmitir(perfil, empresa.id);
  const db = await supabaseServidor();
  const desde = somarMeses(competenciaDe(new Date()), -3);

  const [{ data: recs, error }, { data: geradas }, { data: emp }, { data: bols }] = await Promise.all([
    db.from("nota_recorrente").select("*, tomador:tomador(nome, documento, email)").eq("empresa_id", empresa.id).order("dia").order("hora"),
    db.from("nota")
      .select("id, situacao, competencia, valor_servico, numero_nfse, motivo_rejeicao, criado_em, recorrencia_id, tomador:tomador(nome), envios:envio_nota(canal, situacao, erro)")
      .eq("empresa_id", empresa.id).not("recorrencia_id", "is", null).gte("competencia", desde)
      .order("competencia", { ascending: false }).order("criado_em", { ascending: false }).limit(200),
    db.from("empresa").select("regime_iss, regime").eq("id", empresa.id).single(),
    // boletos ligados aos agendamentos (0038); sem o SQL, a consulta falha e a tela segue sem boletos
    db.from("boleto").select(COLUNAS_BOLETO).eq("empresa_id", empresa.id).eq("situacao", "ligado").not("recorrencia_id", "is", null).gte("competencia", desde).order("competencia", { ascending: false }).limit(1000),
  ]);
  const boletos = (bols ?? []) as BoletoLinha[];
  const boletosDe = (recId: string) => boletos.filter((b) => b.recorrencia_id === recId);
  // competência que o selo olha: a da próxima emissão (ou a deste mês, se não há próxima)
  const compSelo = (r: { proxima_em: string | null }) => (r.proxima_em ? competenciaDe(new Date(r.proxima_em)) : competenciaDe(new Date()));
  if (error) {
    return (
      <>
        <div className="cab"><div><h1>Agendar notas</h1></div></div>
        <p className="msg alerta">A tela de notas agendadas ainda não foi ligada no banco (falta rodar o SQL 0035). Detalhe: {error.message}</p>
      </>
    );
  }
  const lista = (recs ?? []) as unknown as Rec[];
  const notas = (geradas ?? []).map((n) => ({
    ...n,
    tomador: n.tomador as unknown as { nome: string } | null,
    envios: (n.envios as unknown as { canal: string; situacao: string; erro: string | null }[] | null) ?? [],
  }));
  const ultimaNota = new Map<string, (typeof notas)[number]>();
  for (const n of notas) if (!ultimaNota.has(String(n.recorrencia_id))) ultimaNota.set(String(n.recorrencia_id), n);
  const ativas = lista.filter((r) => r.ativa && r.proxima_em);
  const proxima = ativas.map((r) => r.proxima_em!).sort()[0] ?? null;
  const situacao = (r: Rec) => situacaoAgendamento(r, ultimaNota.get(r.id));
  const comProblema = lista.filter((r) => situacao(r).cor === "vermelho").length;
  const issFixo = emp?.regime_iss === "sociedade_profissionais";
  const aConferir = pode ? await boletosParaConferir(empresa.id) : 0;

  let form: null | { rec: Rec | null; ibscbs: Awaited<ReturnType<typeof ibsCbsParaTela>> | null; tomadores: { id: string; nome: string; documento: string }[]; servicos: ServicoLista[] } = null;
  if (pode && (busca.nova || busca.editar)) {
    const [{ data: tomadores }, { data: servicos }] = await Promise.all([
      db.from("tomador").select("id, nome, documento").eq("empresa_id", empresa.id).order("nome").limit(2000),
      db.from("servico").select("id, nome, descricao, codigo_tributacao_nacional, codigo_nbs, cclasstrib, cind_op").eq("empresa_id", empresa.id).eq("ativo", true).order("nome", { nullsFirst: false }).order("descricao").limit(500),
    ]);
    const rec = busca.editar ? lista.find((r) => r.id === busca.editar) ?? null : null;
    const valoresIbs = rec && levaIbsCbs(emp?.regime) ? await ibsCbsParaTela(db, { ...rec, competencia: rec.inicio }, emp?.regime) : null;
    if (busca.nova || rec) form = { rec, ibscbs: valoresIbs, tomadores: tomadores ?? [], servicos: servicos ?? [] };
  }
  const excluindo = pode && busca.excluir ? lista.find((r) => r.id === busca.excluir) ?? null : null;
  const detalhando = busca.detalhes ? lista.find((r) => r.id === busca.detalhes) ?? null : null;
  const emitindo = pode && busca.agora ? lista.find((r) => r.id === busca.agora) ?? null : null;
  const temNotas = (id: string) => notas.some((n) => n.recorrencia_id === id);

  return (
    <>
      <div className="cab">
        <div>
          <h1>Agendar notas</h1>
          <p>{empresa.razao_social} · notas que saem sozinhas todo mês, no dia e hora marcados (horário de Brasília).</p>
        </div>
        <div className="acoes">
          {eEscritorio(perfil) && <Link className="botao secundario" href="/agendadas/acompanhar">Acompanhar todas as empresas</Link>}
          {pode && <Link className="botao secundario" href="/agendadas?boletos=1" scroll={false}>Vincular boletos{aConferir ? ` (${aConferir} para conferir)` : ""}</Link>}
          {pode && <Link className="botao secundario" href="/notas/repetir?agendar=1">Repetir mês anterior e agendar</Link>}
          {pode && <Link className="botao" href="/agendadas?nova=1" scroll={false}>+ Agendar</Link>}
        </div>
      </div>

      {!pode && <p className="msg alerta">Seu acesso a esta empresa é só de consulta: não dá para agendar notas.</p>}

      <div className="indicadores">
        <div className="indicador"><span className="rot">Agendamentos ativos</span><span className="val">{ativas.length}</span><span className="sub">de {lista.length} cadastradas</span></div>
        <div className="indicador"><span className="rot">Próxima emissão</span><span className="val" style={{ fontSize: 20 }}>{quando(proxima)}</span><span className="sub">{proxima ? "horário de Brasília" : "nada agendado"}</span></div>
        <div className={`indicador${comProblema ? " erro" : ""}`}><span className="rot">Com problema</span><span className="val">{comProblema}</span><span className="sub">{comProblema ? "veja em vermelho abaixo" : "tudo certo"}</span></div>
        <div className="indicador"><span className="rot">Notas geradas</span><span className="val">{notas.filter((n) => n.competencia === competenciaDe(new Date())).length}</span><span className="sub">neste mês</span></div>
      </div>

      <section className="cartao" aria-labelledby="t-rec" style={{ marginTop: 18 }}>
        <div className="cartao-cab">
          <h2 id="t-rec" style={{ margin: 0 }}>Agendamentos</h2>
          <div className="legenda-status"><span className="st verde">Em dia</span><span className="st amarelo">Atenção</span><span className="st vermelho">Com erro</span><span className="st cinza">Pausado</span></div>
        </div>
        {lista.length === 0 ? (
          <p className="suave" style={{ margin: 0 }}>Nenhuma nota agendada ainda.{pode && <> <Link href="/agendadas?nova=1" scroll={false}>Agende a primeira</Link> ou use <Link href="/notas/repetir?agendar=1">Repetir mês anterior e agendar</Link>.</>}</p>
        ) : (
          <div className="tabela">
            <table>
              <thead><tr><th>Cliente</th><th>Serviço</th><th className="num">Valor</th><th>Situação</th><th><span className="so-leitor">Ações</span></th></tr></thead>
              <tbody>
                {lista.map((r) => {
                  const s = situacao(r);
                  return (
                    <tr key={r.id} className={s.cor === "vermelho" ? "linha-vermelha" : s.cor === "amarelo" ? "linha-amarela" : undefined}>
                      <td><strong>{r.tomador?.nome ?? "—"}</strong><span className="suave">{r.tomador?.documento ? documento(r.tomador.documento) : ""}{r.enviar_email ? (r.tomador?.email ? " · e-mail automático" : " · sem e-mail no cadastro") : ""}</span></td>
                      <td><span className="nowrap">{codigoServico(r.codigo_tributacao_nacional)}</span><span className="suave" style={{ display: "block", whiteSpace: "pre-line" }}>{r.descricao.length > 90 ? `${r.descricao.slice(0, 90)}…` : r.descricao}</span></td>
                      <td className="num"><b>{reais(r.valor_servico)}</b>
                        {boletosDe(r.id).some((b) => b.competencia === compSelo(r))
                          ? <span className="selo-boleto" title={`Boleto de ${mes(compSelo(r))} anexado`}>boleto {mes(compSelo(r))}</span>
                          : r.esperar_boleto && r.ativa && r.proxima_em ? <span className="selo-boleto falta" title="O e-mail espera o boleto por até 3 dias depois da nota autorizada">falta boleto {mes(compSelo(r))}</span> : null}
                      </td>
                      <td>
                        <span className={`st ${s.cor}`}>{s.rotulo}</span>
                        {s.detalhe && <span className="suave" style={{ display: "block", maxWidth: 340, color: s.cor === "vermelho" ? "var(--erro)" : undefined }}>{s.detalhe}</span>}
                      </td>
                      <td className="num">
                        <span className="acoes-linha">
                          <Link className="botao mini" href={`/agendadas?detalhes=${r.id}`} scroll={false}>Detalhes</Link>
                          {pode && !s.encerrada && (
                            <form action={pausarOuRetomar}>
                              <input type="hidden" name="empresa_id" value={empresa.id} />
                              <input type="hidden" name="id" value={r.id} />
                              <button type="submit" name="acao" value={r.ativa ? "pausar" : "retomar"} className="mini secundario">{r.ativa ? "Pausar" : "Retomar"}</button>
                            </form>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {detalhando && (() => {
        const daRec = notas.filter((n) => n.recorrencia_id === detalhando.id);
        const s = situacao(detalhando);
        return (
        <Janela titulo={detalhando.tomador?.nome ?? "Agendamento"} fechar="/agendadas">
        <div><span className={`st ${s.cor}`}>{s.rotulo}</span>{s.detalhe && <span className="suave" style={{ marginLeft: 8, color: s.cor === "vermelho" ? "var(--erro)" : undefined }}>{s.detalhe}</span>}</div>
        <div className="dados-agenda">
          <div><span>Valor fixo</span><b>{reais(detalhando.valor_servico)}</b></div>
          <div><span>Quando</span><b>{textoAgenda(detalhando.dia, detalhando.hora)}</b></div>
          <div><span>Próxima</span><b>{detalhando.ativa && detalhando.proxima_em ? quando(detalhando.proxima_em) : "—"}</b></div>
          <div><span>Período</span><b>{mes(detalhando.inicio)}{detalhando.fim ? ` a ${mes(detalhando.fim)}` : " em diante"}</b></div>
        </div>
        <p className="suave" style={{ margin: 0, whiteSpace: "pre-line" }}>{codigoServico(detalhando.codigo_tributacao_nacional)} · {detalhando.descricao}{detalhando.enviar_email ? (detalhando.tomador?.email ? ` · e-mail automático para ${detalhando.tomador.email}` : " · sem e-mail no cadastro do cliente") : " · sem envio por e-mail"}</p>
        {pode && (
          <div className="acoes">
            <Link className="botao secundario" href={`/agendadas?editar=${detalhando.id}`} scroll={false}>Editar agendamento</Link>
            {!s.encerrada && <Link className="botao secundario" href={`/agendadas?agora=${detalhando.id}`} scroll={false}>Emitir agora</Link>}
            {daRec.length === 0 && !temNotas(detalhando.id) && <Link className="botao perigo" href={`/agendadas?excluir=${detalhando.id}`} scroll={false}>Excluir</Link>}
          </div>
        )}
        <h3>Boletos</h3>
        {(() => {
          const lista = boletosDe(detalhando.id);
          return (
            <>
              {lista.length === 0 ? <p className="suave" style={{ margin: 0 }}>Nenhum boleto anexado a este agendamento.</p> : (
                <div className="tabela">
                  <table>
                    <thead><tr><th>Competência</th><th className="num">Valor</th><th>Vencimento</th><th>Arquivo</th><th><span className="so-leitor">Ações</span></th></tr></thead>
                    <tbody>
                      {lista.map((b) => (
                        <tr key={b.id}>
                          <td className="nowrap">{mes(b.competencia)}</td>
                          <td className="num">{b.valor ? reais(b.valor) : "—"}</td>
                          <td className="nowrap">{b.vencimento ? b.vencimento.split("-").reverse().join("/") : "—"}</td>
                          <td><a href={`/api/boletos/${b.id}?ver=1`} target="_blank" rel="noopener">{b.nome_original ?? "boleto.pdf"}</a></td>
                          <td className="num">{pode && (
                            <form action={descartarBoleto}>
                              <input type="hidden" name="empresa_id" value={empresa.id} />
                              <input type="hidden" name="boleto_id" value={b.id} />
                              <button type="submit" className="mini secundario">Tirar</button>
                            </form>
                          )}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {pode && (
                <>
                  <EnviarBoletos empresaId={empresa.id} competencia={compSelo(detalhando).slice(0, 7)} destino={{ tipo: "recorrencia", id: detalhando.id }} rotulo="Anexar boleto" />
                  <form action={esperarBoleto} className="acoes">
                    <input type="hidden" name="empresa_id" value={empresa.id} />
                    <input type="hidden" name="id" value={detalhando.id} />
                    <span className="suave">{detalhando.esperar_boleto ? "O e-mail espera o boleto do mês por até 3 dias depois da nota autorizada." : "O e-mail sai logo depois da nota autorizada, com o boleto se já estiver anexado."}</span>
                    <button type="submit" name="esperar" value={detalhando.esperar_boleto ? "nao" : "sim"} className="mini secundario">{detalhando.esperar_boleto ? "Não esperar o boleto" : "Esperar o boleto"}</button>
                  </form>
                </>
              )}
            </>
          );
        })()}
        <h3>Notas deste agendamento</h3>
        {daRec.length === 0 ? <p className="suave" style={{ margin: 0 }}>Nenhuma nota gerada por este agendamento ainda.</p> : (
          <div className="tabela">
            <table>
              <thead><tr><th>Competência</th><th>NFS-e</th><th className="num">Valor</th><th>Situação</th><th>E-mail ao cliente</th><th><span className="so-leitor">Abrir</span></th></tr></thead>
              <tbody>
                {daRec.map((n) => {
                  const email = n.envios.filter((e) => e.canal === "email");
                  const ok = email.some((e) => e.situacao === "enviado");
                  const falhou = !ok && email.find((e) => e.situacao === "falhou");
                  return (
                    <tr key={n.id} className={n.situacao === "rejeitada" ? "com-erro" : undefined}>
                      <td className="nowrap">{mes(n.competencia)}</td>
                      <td className="nowrap">{n.numero_nfse ? `nº ${n.numero_nfse}` : "—"}</td>
                      <td className="num">{reais(n.valor_servico)}</td>
                      <td><span className={`selo ${n.situacao}`}>{ROTULO[n.situacao] ?? n.situacao}</span>{n.motivo_rejeicao && <span className="suave" style={{ color: "var(--erro)", display: "block" }}>{n.motivo_rejeicao}</span>}</td>
                      <td>{ok ? "Enviado" : falhou ? <span style={{ color: "var(--erro)" }}>Falhou: {falhou.erro ?? ""}</span> : n.situacao === "autorizada" ? <span className="suave">não enviado</span> : <span className="suave">depois de autorizada</span>}</td>
                      <td className="num"><Link className="botao mini secundario" href={`/notas/${n.id}`}>Abrir a nota</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Janela>
        );
      })()}

      {pode && busca.boletos && (
        <Janela titulo="Vincular boletos" fechar="/agendadas">
          <PainelBoletos empresaId={empresa.id} pode aqui="/agendadas?boletos=1" />
        </Janela>
      )}

      {emitindo && (
        <Janela titulo="Emitir agora" fechar="/agendadas">
          <p style={{ margin: 0 }}>Criar e emitir agora a nota de <b>{mes(competenciaDe(new Date()))}</b> para <b>{emitindo.tomador?.nome}</b>, de {reais(emitindo.valor_servico)}? Ela vai para a Receita em seguida. Se a nota deste mês já existir, nada é feito.</p>
          <Formulario acao={emitirAgora} aoConcluir="/agendadas" botao={<><button type="submit">Sim, emitir agora</button><Link className="botao secundario" href="/agendadas" replace scroll={false}>Cancelar</Link></>}>
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="id" value={emitindo.id} />
          </Formulario>
        </Janela>
      )}

      {excluindo && (
        <Janela titulo="Excluir recorrência" fechar="/agendadas">
          <p style={{ margin: 0 }}>Excluir a recorrência de <b>{excluindo.tomador?.nome}</b> ({reais(excluindo.valor_servico)}, {textoAgenda(excluindo.dia, excluindo.hora)})? Nenhuma nota foi gerada por ela ainda.</p>
          <form action={excluirRecorrencia} className="acoes">
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="id" value={excluindo.id} />
            <button type="submit">Sim, excluir</button>
            <Link className="botao secundario" href="/agendadas" replace scroll={false}>Cancelar</Link>
          </form>
        </Janela>
      )}

      {form && (() => {
        const r = form.rec;
        const pct = percentuaisDaLinha(r);
        const hoje = competenciaDe(new Date());
        return (
          <Janela titulo={r ? "Editar agendamento" : "Agendar nota"} fechar="/agendadas">
            <Formulario acao={salvarRecorrencia} className="grade" aoConcluir="/agendadas"
              botao={<><button type="submit">Agendar</button><Link className="botao secundario" href="/agendadas" replace scroll={false}>Cancelar</Link></>}>
              <input type="hidden" name="id" value={r?.id ?? ""} />
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <label className="largo">Cliente (tomador)
                <select name="tomador_id" defaultValue={r?.tomador_id ?? ""} required>
                  <option value="">Escolha o cliente</option>
                  {form.tomadores.map((t) => <option key={t.id} value={t.id}>{t.nome} · {documento(t.documento)}</option>)}
                </select>
              </label>
              {form.tomadores.length === 0 && <p className="msg alerta largo" style={{ margin: 0 }}>Nenhum cliente cadastrado. <Link href="/tomadores?novo=1">Cadastre o cliente</Link> e volte aqui.</p>}
              <label className="largo">Serviço
                <select name="servico_id" defaultValue={r ? "manter" : ""} required={!r}>
                  {r ? <option value="manter">Manter {codigoServico(r.codigo_tributacao_nacional)}</option> : <option value="">Escolha o serviço</option>}
                  {form.servicos.map((s) => <option key={s.id} value={s.id}>{codigoServico(s.codigo_tributacao_nacional)} · {s.nome || s.descricao.slice(0, 70)}</option>)}
                </select>
              </label>
              {form.servicos.length === 0 && !r && <p className="msg alerta largo" style={{ margin: 0 }}>Nenhum serviço cadastrado. <Link href="/servicos?novo=1">Cadastre o serviço</Link> e volte aqui.</p>}
              {levaIbsCbs(emp?.regime) && <IbsCbsDoServicoEscolhido servicos={form.servicos.map(servicoIbsCbs)}
                atual={r && form.ibscbs ? { codigo: r.codigo_tributacao_nacional, nbs: String(r.codigo_nbs ?? ""), dados: { valores: form.ibscbs, servico: form.servicos.filter((s) => s.id === r.servico_id).map(servicoIbsCbs)[0] ?? null } } : null} />}
              <label className="largo">Descrição da nota<textarea name="descricao" defaultValue={r?.descricao ?? ""} required maxLength={2000} placeholder="Ex.: Honorários contábeis referentes a {mes}" /></label>
              <label>Valor fixo (R$)<input name="valor" defaultValue={r ? String(r.valor_servico).replace(".", ",") : ""} required inputMode="decimal" /></label>
              <label>Desconto incondicional (R$)<input name="desconto_incondicionado" defaultValue={descontoTela(r?.desconto_incondicionado)} inputMode="decimal" placeholder="0,00" /></label>
              <label>Desconto condicional (R$)<input name="desconto_condicionado" defaultValue={descontoTela(r?.desconto_condicionado)} inputMode="decimal" placeholder="0,00" /></label>
              <label>Dia do mês<input name="dia" type="number" min={1} max={31} defaultValue={r?.dia ?? 10} required /></label>
              <label>Horário (Brasília)<input name="hora" type="time" defaultValue={r ? r.hora.slice(0, 5) : "08:00"} required /></label>
              <label>Primeira nota (mês)<input name="inicio" type="month" defaultValue={(r?.inicio ?? hoje).slice(0, 7)} required /></label>
              <label>Última nota (mês, opcional)<input name="fim" type="month" defaultValue={r?.fim ? r.fim.slice(0, 7) : ""} /></label>
              <label>Mandar a nota por e-mail ao cliente<input name="enviar_email" type="checkbox" defaultChecked={r ? r.enviar_email : true} /></label>
              <p className="suave largo" style={{ margin: 0 }}>Dia 29, 30 ou 31 em mês mais curto: a nota sai no último dia do mês. A competência é o mês da emissão.</p>
              {(exigeObra(r?.codigo_tributacao_nacional) || form.servicos.some((s) => exigeObra(s.codigo_tributacao_nacional))) && <details className="largo" open={exigeObra(r?.codigo_tributacao_nacional)}>
                <summary>Dados da obra (só para serviço de obra, ex.: 07.02)</summary>
                <div className="grade" style={{ marginTop: 10 }}><CamposObra obra={obraDaLinha(r?.obra)} /></div>
              </details>}
              <details className="largo" open={Boolean(r?.iss_retido) || TRIBUTOS_RETIDOS.some((t) => pct[t])}>
                <summary>ISS retido e retenções</summary>
                <div className="grade" style={{ marginTop: 10 }}>
                  {issFixo ? (
                    <p className="msg alerta largo" style={{ margin: 0 }}>ISS fixo (sociedade de profissionais): o tomador não retém ISS.</p>
                  ) : (
                    <>
                      <label>ISS retido pelo tomador<input name="iss_retido" type="checkbox" defaultChecked={Boolean(r?.iss_retido)} /></label>
                      <label>Alíquota ISS (%) se retido<input name="aliquota_iss" defaultValue={r?.aliquota_iss == null ? "" : String(r.aliquota_iss).replace(".", ",")} inputMode="decimal" /></label>
                    </>
                  )}
                  {TRIBUTOS_RETIDOS.map((t) => (
                    <label key={t}>{ROTULO_RETENCAO[t]} (%)<input name={`ret_${t}`} defaultValue={pct[t] ? pct[t]!.replace(".", ",") : ""} inputMode="decimal" placeholder={`ex.: ${EXEMPLO_RETENCAO[t]}`} /></label>
                  ))}
                </div>
              </details>
              {r && <p className="suave largo" style={{ margin: 0 }}>A mudança vale para as próximas notas. As já emitidas não mudam.</p>}
            </Formulario>
          </Janela>
        );
      })()}
    </>
  );
}
