import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { Janela } from "@/components/janela";
import { BarraLote, MarcarTodas } from "@/components/marcar-notas";
import { podeEmitir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { empresaAtual } from "@/lib/empresa-atual";
import { codigoServico, documento } from "@/lib/formato";
import { competenciaAtual } from "@/lib/importacao/repetir-mes";
import { reais } from "@/lib/money";
import { textoAgenda } from "@/lib/recorrentes/agenda";
import { supabaseServidor } from "@/lib/supabase/server";
import { apagarRascunhoRepetido, emitirOuAgendarLote } from "../actions";
import { ImportarClientes } from "./importar-clientes";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]} de ${c.slice(0, 4)}`;
const curto = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;
const ROTULO: Record<string, string> = { na_fila: "Na fila", enviando: "Enviando", autorizada: "Autorizada", rejeitada: "Rejeitada", cancelada: "Cancelada", substituida: "Substituída" };

/**
 * Importar notas por planilha de clientes (pedido do José, 06/12/2026; ex.: academia com mensalidades).
 * Passo 1: a planilha (CPF/CNPJ, nome, e-mail, valor) é lida e conferida; o serviço é escolhido na tela; os
 * clientes novos são cadastrados e cada linha vira um rascunho. Passo 2: conferir e emitir em lote (ou agendar).
 */
export default async function PlanilhaClientes({ searchParams }: { searchParams: Promise<{ para?: string; apagar?: string }> }) {
  const perfil = await perfilAtual();
  const empresa = await empresaAtual(perfil);
  if (!empresa) redirect("/empresas");
  const busca = await searchParams;
  const para = busca.para && /^\d{4}-(0[1-9]|1[0-2])$/.test(busca.para) ? `${busca.para}-01` : competenciaAtual();
  const aqui = `/notas/planilha?para=${para.slice(0, 7)}`;
  const pode = podeEmitir(perfil, empresa.id);

  const db = await supabaseServidor();
  const [{ data: servicos }, { data: doMes }] = await Promise.all([
    db.from("servico").select("id, nome, descricao, codigo_tributacao_nacional, valor_padrao").eq("empresa_id", empresa.id).eq("ativo", true).order("nome", { nullsFirst: false }).order("descricao").limit(500),
    db.from("nota")
      .select("id, situacao, descricao, valor_servico, codigo_tributacao_nacional, iss_retido, valor_liquido, motivo_rejeicao, recorrencia_id, tomador:tomador(nome, documento)")
      .eq("empresa_id", empresa.id).eq("competencia", para).eq("origem", "planilha").order("criado_em").limit(2000),
  ]);
  const notas = (doMes ?? []).map((n) => ({ ...n, tomador: n.tomador as unknown as { nome: string; documento: string } | null }));
  const aConferir = notas.filter((n) => n.situacao === "rascunho" || n.situacao === "rejeitada");
  const enviadas = notas.filter((n) => n.situacao !== "rascunho" && n.situacao !== "rejeitada");
  const idsRec = aConferir.map((n) => n.recorrencia_id).filter(Boolean) as string[];
  const { data: recs } = idsRec.length
    ? await db.from("nota_recorrente").select("id, dia, hora").eq("empresa_id", empresa.id).in("id", idsRec)
    : { data: [] as { id: string; dia: number; hora: string }[] };
  const agenda = new Map((recs ?? []).map((r) => [String(r.id), r]));
  const apagando = busca.apagar && pode ? aConferir.find((n) => n.id === busca.apagar && n.situacao === "rascunho") ?? null : null;
  const totalConferir = aConferir.reduce((a, n) => a + Number(n.valor_servico), 0);

  return (
    <>
      <div className="cab">
        <div>
          <h1>Importar planilha de clientes</h1>
          <p>{empresa.razao_social} · cada linha da planilha vira uma nota de {nomeMes(para)}. Nada é emitido sem você mandar.</p>
        </div>
      </div>

      {!pode && <p className="msg alerta">Seu acesso a esta empresa é só de consulta: não dá para importar nem emitir notas.</p>}

      {pode && (
        <section className="cartao" aria-labelledby="t-planilha">
          <div className="cartao-cab">
            <h2 id="t-planilha" style={{ margin: 0 }}>1. Enviar a planilha e escolher o serviço</h2>
            <span className="suave">Colunas: CPF ou CNPJ, Nome, E-mail (opcional), Valor e Descrição (opcionais). Pode ser planilha de outro sistema, com esses títulos na primeira linha.</span>
          </div>
          <ImportarClientes
            empresaId={empresa.id}
            competencia={para.slice(0, 7)}
            servicos={(servicos ?? []).map((s) => ({
              id: String(s.id),
              titulo: `${codigoServico(s.codigo_tributacao_nacional)} · ${s.nome || String(s.descricao).slice(0, 60)}`,
              descricao: String(s.descricao),
              valorPadrao: s.valor_padrao == null ? null : String(s.valor_padrao),
            }))}
          />
        </section>
      )}

      <section className="cartao" aria-labelledby="t-conferir" style={{ marginTop: 18 }}>
        <div className="cartao-cab">
          <h2 id="t-conferir" style={{ margin: 0 }}>2. Conferir e emitir em {curto(para)}</h2>
          <span className="suave">{aConferir.length > 0 ? `${aConferir.length} rascunho${aConferir.length === 1 ? "" : "s"} da planilha · total ${reais(totalConferir.toFixed(2))}. ` : ""}Marque e emita todas de uma vez, ou agende para todo mês.</span>
        </div>
        {aConferir.length === 0 ? (
          <p className="suave" style={{ margin: 0 }}>{enviadas.length > 0 ? "Nenhum rascunho esperando. As notas da planilha já foram enviadas." : "Nenhum rascunho ainda. Envie a planilha no passo 1."}</p>
        ) : (
          <Formulario acao={emitirOuAgendarLote} botao={false} aoConcluir={aqui}>
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="para" value={para.slice(0, 7)} />
            <div className="tabela largo">
              <table>
                <thead><tr><th style={{ width: 36 }}>{pode && <MarcarTodas nome="nota" />}</th><th>Cliente</th><th>Serviço</th><th>Descrição</th><th className="num">Valor</th><th>Situação</th><th><span className="so-leitor">Ações</span></th></tr></thead>
                <tbody>
                  {aConferir.map((n) => {
                    const ag = n.recorrencia_id ? agenda.get(String(n.recorrencia_id)) : undefined;
                    return (
                      <tr key={n.id} className={n.situacao === "rejeitada" ? "com-erro" : undefined}>
                        <td><input type="checkbox" name="nota" value={n.id} disabled={!pode} aria-label={`Emitir ${n.tomador?.nome ?? "nota"}`} /></td>
                        <td><strong>{n.tomador?.nome ?? "—"}</strong><span className="suave">{n.tomador?.documento ? documento(n.tomador.documento) : ""}</span></td>
                        <td className="nowrap">{codigoServico(n.codigo_tributacao_nacional)}</td>
                        <td>
                          <span style={{ whiteSpace: "pre-line" }}>{n.descricao}</span>
                          {n.iss_retido && <span className="suave" style={{ display: "block" }}>ISS retido pelo tomador</span>}
                          {n.motivo_rejeicao && <span className="suave" style={{ color: "var(--erro)", display: "block" }}>{n.motivo_rejeicao}</span>}
                        </td>
                        <td className="num"><b>{reais(n.valor_servico)}</b>{n.valor_liquido != null && String(n.valor_liquido) !== String(n.valor_servico) && <span className="suave">líquido {reais(n.valor_liquido)}</span>}</td>
                        <td>
                          {ag && n.situacao === "rascunho"
                            ? <><span className="selo na_fila">Agendada</span><span className="suave" style={{ display: "block" }}>todo mês, {textoAgenda(ag.dia, ag.hora)}</span></>
                            : <span className={`selo ${n.situacao === "rejeitada" ? "rejeitada" : "alerta"}`}>{n.situacao === "rejeitada" ? "Rejeitada" : "A conferir"}</span>}
                        </td>
                        <td className="num nowrap">
                          {pode && <>
                            <Link className="botao mini secundario" href={`/notas/nova?editar=${n.id}`}>Editar</Link>{" "}
                            {n.situacao === "rascunho" && <Link className="botao mini secundario" href={`${aqui}&apagar=${n.id}`} scroll={false}>Apagar</Link>}
                          </>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {pode && (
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
                  <h3 style={{ margin: 0 }}>Ou agendar as marcadas para todo mês</h3>
                  <p className="suave" style={{ margin: "4px 0 0" }}>
                    Cada nota marcada sai sozinha no dia e horário abaixo (horário de Brasília), a partir do primeiro mês escolhido, com os mesmos dados.
                    Dica: escreva {"{mes}"} na descrição para sair o mês certo (ex.: Mensalidade de {"{mes}"}).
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
            Já enviadas da planilha: {Object.entries(enviadas.reduce<Record<string, number>>((a, n) => ({ ...a, [n.situacao]: (a[n.situacao] ?? 0) + 1 }), {})).map(([s, q]) => `${q} ${(ROTULO[s] ?? s).toLowerCase()}`).join(", ")}.{" "}
            <Link href={`/notas?de=${para.slice(0, 7)}&ate=${para.slice(0, 7)}`}>Ver nas notas</Link>
          </p>
        )}
      </section>

      {apagando && (
        <Janela titulo="Apagar rascunho" fechar={aqui}>
          <p style={{ margin: 0 }}>Apagar o rascunho de <b>{apagando.tomador?.nome ?? "nota"}</b> de {reais(apagando.valor_servico)}? Ele sai da lista e não vai para a Receita. O cliente continua cadastrado.</p>
          <form action={apagarRascunhoRepetido} className="acoes">
            <input type="hidden" name="empresa_id" value={empresa.id} />
            <input type="hidden" name="id" value={apagando.id} />
            <input type="hidden" name="para" value={para.slice(0, 7)} />
            <input type="hidden" name="volta" value="planilha" />
            <button type="submit">Sim, apagar</button>
            <Link className="botao secundario" href={aqui} replace scroll={false}>Cancelar</Link>
          </form>
        </Janela>
      )}
    </>
  );
}
