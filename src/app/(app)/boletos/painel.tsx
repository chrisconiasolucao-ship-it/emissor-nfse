import Link from "next/link";
import { EnviarBoletos } from "@/components/enviar-boletos";
import { Formulario } from "@/components/formulario";
import { candidatosDaCompetencia, COLUNAS_BOLETO, type BoletoLinha } from "@/lib/boletos/guardar";
import { documento } from "@/lib/formato";
import { reais } from "@/lib/money";
import { competenciaDe, somarMeses } from "@/lib/recorrentes/agenda";
import { supabaseServidor } from "@/lib/supabase/server";
import { descartarBoleto, ligarBoleto } from "./actions";

const mes = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;
const data = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

/** Quantos boletos da empresa estão para conferir (botão "Vincular boletos" mostra o número). 0 sem o SQL 0038. */
export async function boletosParaConferir(empresaId: string): Promise<number> {
  const { count, error } = await (await supabaseServidor()).from("boleto").select("id", { count: "exact", head: true }).eq("empresa_id", empresaId).eq("situacao", "conferir");
  return error ? 0 : count ?? 0;
}

/**
 * Vincular boletos (pedido do José, 07/12/2026), aberto numa janela em Agendar notas e em Notas (sem item de menu
 * próprio: o escritório não emite boletos, só junta o que o cliente gerou). Vários PDFs ou um ZIP de uma vez: o
 * sistema lê CPF/CNPJ do pagador, valor e vencimento e liga cada boleto à nota agendada ou avulsa da competência
 * escolhida. O que não casar fica em "Boletos para conferir", com o motivo, para ligar à mão.
 */
export async function PainelBoletos({ empresaId, pode, aqui }: { empresaId: string; pode: boolean; aqui: string }) {
  const db = await supabaseServidor();
  const empresa = { id: empresaId };
  const atual = competenciaDe(new Date());
  const [{ data: conf, error }, { data: lig }] = await Promise.all([
    db.from("boleto").select(COLUNAS_BOLETO).eq("empresa_id", empresa.id).eq("situacao", "conferir").order("criado_em", { ascending: false }).limit(200),
    db.from("boleto").select(`${COLUNAS_BOLETO}, recorrencia:nota_recorrente(tomador:tomador(nome)), nota:nota(numero_nfse, tomador:tomador(nome))`)
      .eq("empresa_id", empresa.id).eq("situacao", "ligado").gte("competencia", somarMeses(atual, -2)).order("criado_em", { ascending: false }).limit(100),
  ]);
  if (error) {
    return (
      <>
        <p className="msg alerta">Os boletos ainda não foram ligados no banco (falta rodar o SQL 0038). Detalhe: {error.message}</p>
      </>
    );
  }
  const conferir = (conf ?? []) as BoletoLinha[];
  type Ligado = BoletoLinha & { recorrencia: { tomador: { nome: string } | null } | null; nota: { numero_nfse: string | null; tomador: { nome: string } | null } | null };
  const ligados = (lig ?? []) as unknown as Ligado[];
  // opções de cada competência que tem boleto para conferir
  const comps = [...new Set(conferir.map((b) => b.competencia))];
  const opcoes = new Map(await Promise.all(comps.map(async (c) => [c, await candidatosDaCompetencia(db, empresa.id, c)] as const)));

  return (
    <>
      {pode ? (
        <section aria-labelledby="t-enviar">
          <p className="suave" style={{ marginTop: 0 }}>
            Escolha os PDFs dos boletos (pode marcar vários) ou um ZIP com todos, e o mês das notas. O sistema lê o CPF/CNPJ do pagador e o valor de cada boleto e
            liga à nota agendada ou avulsa daquele mês com o mesmo cliente e o mesmo valor. Boleto escaneado (foto) não dá para ler: ele fica para conferir.
          </p>
          <EnviarBoletos empresaId={empresa.id} competencia={atual.slice(0, 7)} />
        </section>
      ) : <p className="msg alerta">Seu acesso a esta empresa é só de consulta: não dá para vincular boletos.</p>}

      <section aria-labelledby="t-conferir" style={{ marginTop: 18 }}>
        <div className="cartao-cab"><h3 id="t-conferir" style={{ margin: 0 }}>Boletos para conferir</h3><span className="suave">{conferir.length ? `${conferir.length} sem nota ligada` : "nenhum"}</span></div>
        {conferir.length === 0 ? <p className="suave" style={{ margin: 0 }}>Todos os boletos enviados estão ligados a uma nota.</p> : (
          <div className="tabela">
            <table>
              <thead><tr><th>Boleto</th><th>Lido do PDF</th><th>Por que não ligou</th><th>Ligar a</th></tr></thead>
              <tbody>
                {conferir.map((b) => {
                  const lista = [...(opcoes.get(b.competencia) ?? [])].sort((x, y) => Number(y.documento === b.pagador_documento) - Number(x.documento === b.pagador_documento) || x.nome.localeCompare(y.nome));
                  return (
                    <tr key={b.id} className="linha-amarela">
                      <td><a href={`/api/boletos/${b.id}?ver=1`} target="_blank" rel="noopener">{b.nome_original ?? "boleto.pdf"}</a><span className="suave" style={{ display: "block" }}>mês {mes(b.competencia)}</span></td>
                      <td className="nowrap">{b.valor ? reais(b.valor) : "valor —"}<span className="suave" style={{ display: "block" }}>{b.pagador_documento ? documento(b.pagador_documento) : "pagador —"} · vence {data(b.vencimento)}</span></td>
                      <td><span style={{ color: "var(--alerta)" }}>{b.motivo ?? "—"}</span></td>
                      <td>
                        {pode && (
                          <div className="acoes-linha">
                            <Formulario acao={ligarBoleto} aoConcluir={aqui} className="acoes" botao={<button type="submit" className="mini">Ligar</button>}>
                              <input type="hidden" name="empresa_id" value={empresa.id} />
                              <input type="hidden" name="boleto_id" value={b.id} />
                              <select name="destino" required defaultValue="" style={{ maxWidth: 300 }}>
                                <option value="" disabled>Escolha a nota de {mes(b.competencia)}</option>
                                {lista.map((c) => <option key={`${c.tipo}:${c.id}`} value={`${c.tipo}:${c.id}`}>{c.nome} · {reais(c.valor)} · {c.tipo === "recorrencia" ? "agendada" : "avulsa"}</option>)}
                              </select>
                            </Formulario>
                            <form action={descartarBoleto}>
                              <input type="hidden" name="empresa_id" value={empresa.id} />
                              <input type="hidden" name="boleto_id" value={b.id} />
                              <button type="submit" className="mini secundario">Descartar</button>
                            </form>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="t-ligados" style={{ marginTop: 18 }}>
        <div className="cartao-cab"><h3 id="t-ligados" style={{ margin: 0 }}>Boletos ligados</h3><span className="suave">últimos 3 meses</span></div>
        {ligados.length === 0 ? <p className="suave" style={{ margin: 0 }}>Nenhum boleto ligado ainda.</p> : (
          <div className="tabela">
            <table>
              <thead><tr><th>Cliente</th><th>Mês</th><th className="num">Valor</th><th>Vencimento</th><th>Ligado a</th><th>Arquivo</th></tr></thead>
              <tbody>
                {ligados.map((b) => (
                  <tr key={b.id}>
                    <td>{b.recorrencia?.tomador?.nome ?? b.nota?.tomador?.nome ?? "—"}</td>
                    <td className="nowrap">{mes(b.competencia)}</td>
                    <td className="num">{b.valor ? reais(b.valor) : "—"}</td>
                    <td className="nowrap">{data(b.vencimento)}</td>
                    <td>{b.recorrencia_id ? "nota agendada" : b.nota_id ? <Link href={`/notas/${b.nota_id}`}>{b.nota?.numero_nfse ? `NFS-e nº ${b.nota.numero_nfse}` : "nota avulsa"}</Link> : "—"}</td>
                    <td><a href={`/api/boletos/${b.id}?ver=1`} target="_blank" rel="noopener">{b.nome_original ?? "boleto.pdf"}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
