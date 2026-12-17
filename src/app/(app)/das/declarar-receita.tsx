import { Formulario } from "@/components/formulario";
import type { Perfil } from "@/lib/auth/permissoes";
import { ATIVIDADES_2027, comparar, type DadosEntregar, type ValorDevido } from "@/lib/das/pgdas2027";
import { documento } from "@/lib/formato";
import { reais } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import { conferirComReceita, consultarDeclaracao, gerarGuiaDas, salvarCredencialReceita, transmitirDeclaracao } from "./api-actions";
import { declaracaoDoMes, situacaoCredencial } from "./pgdas";

type Linha = {
  id: string; operacao: string; situacao: string; tipo_declaracao: number | null; numero_declaracao: string | null; transmitida_em: string | null;
  enviado: unknown; valores_receita: ValorDevido[] | null; valores_nossos: ValorDevido[] | null; mensagens: { codigo: string; texto: string }[] | null;
  arquivos: Record<string, string> | null; guia: Record<string, unknown> | null; erro: string | null; criado_em: string;
};

const OPERACAO: Record<string, string> = { conferencia: "Conferência (sem transmitir)", transmissao: "Transmissão", guia: "DAS gerado", consulta: "Consulta de declaração" };
const ARQUIVO: Record<string, string> = { declaracao: "Declaração", recibo: "Recibo", maed: "Notificação da MAED", darf_maed: "DARF da MAED", das: "DAS" };
const quando = (s: string | null) => (s ? new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
const data8 = (s: unknown) => (typeof s === "string" && /^\d{8}$/.test(s) ? `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}` : "—");
const mascara = (s: string) => (s.length <= 8 ? "••••" : `${s.slice(0, 4)}••••${s.slice(-4)}`);

function Arquivos({ l }: { l: Linha }) {
  const a = Object.keys(l.arquivos ?? {});
  if (a.length === 0) return null;
  return <span>{a.map((k) => <a key={k} className="botao secundario mini" style={{ marginRight: 6 }} href={`/api/das/${l.id}?a=${k}`}>Baixar {ARQUIVO[k] ?? k}</a>)}</span>;
}

/**
 * Quadro "Declarar na Receita" do TEU DAS: credencial do escritório, atividades do PGDAS-D 2027 montadas pelas notas,
 * Conferir com a Receita (sem transmitir), Transmitir, Gerar DAS e Consultar declaração.
 */
export async function DeclararNaReceita({ perfil, empresa, competencia, edita }: { perfil: Perfil; empresa: { id: string; cnpj: string }; competencia: string; edita: boolean }) {
  const admin = supabaseAdmin();
  const { semSql, credencial } = await situacaoCredencial(admin, perfil.contaId);
  const valeApi = competencia >= "2027-01-01";
  const db = await supabaseServidor();
  const { data: linhasRaw } = valeApi && !semSql
    ? await db.from("das_declaracao").select("id, operacao, situacao, tipo_declaracao, numero_declaracao, transmitida_em, enviado, valores_receita, valores_nossos, mensagens, arquivos, guia, erro, criado_em")
      .eq("empresa_id", empresa.id).eq("competencia", competencia).order("criado_em", { ascending: false }).limit(30)
    : { data: [] };
  const linhas = (linhasRaw ?? []) as Linha[];
  const conf = linhas.find((l) => l.operacao === "conferencia" && l.situacao === "ok") ?? null;
  const trans = linhas.find((l) => l.operacao === "transmissao" && l.situacao === "ok") ?? null;
  const guia = linhas.find((l) => l.operacao === "guia" && l.situacao === "ok") ?? null;
  const d = valeApi ? await declaracaoDoMes(admin, { id: empresa.id, cnpj: empresa.cnpj, contaId: perfil.contaId }, competencia, { tipo: trans ? 2 : 1, primeiroPeriodo: false }) : null;
  const cmp = conf ? comparar(conf.valores_nossos ?? [], conf.valores_receita ?? []) : null;
  // conferência vale para transmitir só se foi depois da última transmissão
  const confValida = conf && (!trans || conf.criado_em > trans.criado_em);
  const enviado = conf?.enviado as DadosEntregar | undefined;

  return (
    <section className="cartao">
      <div className="cartao-cab">
        <h2 style={{ margin: 0 }}>Declarar na Receita (PGDAS-D 2027)</h2>
        {trans ? <span className="selo autorizada">Transmitida{trans.numero_declaracao ? ` · nº ${trans.numero_declaracao}` : ""}</span> : <span className="selo na_fila">Ainda não transmitida</span>}
      </div>
      <p className="suave">
        Pela API gratuita da Receita (Receita Integra), o TEU DAS confere o cálculo com a Receita, transmite a declaração e gera o DAS, sem abrir o portal.
        Vale a partir do período de janeiro/2027: a Receita liga a API em 01/02/2027.
      </p>
      {semSql && <div className="msg alerta">Esta função ainda não está ligada neste banco (falta o SQL 0040_pgdas_api.sql).</div>}

      <h3>Credencial da Receita do escritório</h3>
      {credencial ? (
        <p className={credencial.ultimo_teste_ok === false ? "msg alerta" : "suave"} style={{ marginTop: 0 }}>
          {documento(credencial.documento_autor)} · Client ID {mascara(credencial.client_id)}
          {credencial.valido_ate && <> · válida até {new Date(`${credencial.valido_ate}T12:00:00`).toLocaleDateString("pt-BR")}</>}
          {credencial.ultimo_teste_em && <> · último teste em {quando(credencial.ultimo_teste_em)}: {credencial.ultimo_teste_ok ? "aceita pela Receita" : "não passou"}</>}
        </p>
      ) : !semSql && <p className="msg alerta" style={{ marginTop: 0 }}>Falta a credencial: sem ela, o TEU DAS não fala com a Receita. Vale para todas as empresas do escritório.</p>}
      {perfil.papel === "escritorio_admin" && !semSql && (
        <details open={!credencial}>
          <summary>{credencial ? "Trocar a credencial" : "Cadastrar a credencial"}</summary>
          <p className="suave">Gere uma vez em <strong>consumo.tributos.gov.br</strong> (entre com o gov.br do CNPJ do escritório) › Gerar Credencial de Acesso para API › Nova Credencial › Gerar Token. Copie o Client ID e o Client Secret. Cada empresa precisa dar procuração eletrônica ao escritório no e-CAC.</p>
          <Formulario acao={salvarCredencialReceita} className="grade" botao={<button type="submit">Guardar credencial</button>}>
            <label>CNPJ do escritório (quem gerou)<input name="documento" inputMode="numeric" defaultValue={credencial?.documento_autor ?? ""} required /></label>
            <label>Client ID<input name="client_id" autoComplete="off" defaultValue={credencial?.client_id ?? ""} required /></label>
            <label>Client Secret{credencial && <span className="suave"> (em branco mantém o atual)</span>}<input name="client_secret" type="password" autoComplete="new-password" required={!credencial} /></label>
            <label>Válida até (opcional)<input name="valido_ate" type="date" defaultValue={credencial?.valido_ate ?? ""} /></label>
          </Formulario>
        </details>
      )}

      {!valeApi ? (
        <p className="suave">Escolha uma competência de janeiro/2027 em diante para declarar pela API. Até dezembro/2026 a declaração continua no portal do PGDAS-D.</p>
      ) : d && (
        <>
          <h3>Atividades que vão na declaração</h3>
          {d.pendencias.map((x) => <div key={x} className="msg erro">{x}</div>)}
          {d.avisos.map((x) => <div key={x} className="msg alerta">{x}</div>)}
          {d.dados && d.dados.declaracao.atividades.length > 0 && (
            <div className="tabela">
              <table>
                <thead><tr><th>Atividade do PGDAS-D 2027</th><th>Estabelecimento</th><th>Onde</th><th>ISS retido</th><th className="num">Receita</th></tr></thead>
                <tbody>
                  {d.dados.declaracao.atividades.flatMap((a) => a.receitasAtividade.map((r, i) => (
                    <tr key={`${a.idAtividade}-${i}`}>
                      <td>{a.idAtividade} · {ATIVIDADES_2027[a.idAtividade]}</td>
                      <td>{documento(r.estabelecimento)}</td>
                      <td>{r.codigoMunicipio ? `outro município (código ${r.codigoMunicipio}, ${r.uf})` : "município da matriz"}</td>
                      <td>{r.qualificacoesTributarias.length > 0 ? "sim" : "não"}</td>
                      <td className="num">{reais(r.valor.toFixed(2))}</td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
          )}
          {d.dados && <p className="suave">Receita do mês: <strong>{reais(d.dados.declaracao.receitaPaMercadoInterno.toFixed(2))}</strong> · contribuinte {documento(d.dados.cnpjCompleto)}{d.dados.declaracao.folhasSalario ? ` · folha do mês ${reais(d.dados.declaracao.folhasSalario.at(-1)!.valor.toFixed(2))}` : ""}</p>}

          {edita && credencial && d.pendencias.length === 0 && (
            <Formulario acao={conferirComReceita} className="grade" botao={<button type="submit">Conferir com a Receita</button>}>
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <input type="hidden" name="competencia" value={competencia} />
              <label>Tipo<select name="tipo" defaultValue=""><option value="">{trans ? "Retificadora (já transmitida)" : "Original"}</option><option value="1">Original</option><option value="2">Retificadora</option></select></label>
              <label className="check"><input type="checkbox" name="primeiro_periodo" /> 1º mês da empresa no Simples (manda receitas e folhas anteriores)</label>
            </Formulario>
          )}

          {conf && cmp && (
            <>
              <h3>Comparação: TEU DAS × Receita <span className="suave" style={{ fontWeight: 400 }}>(conferido em {quando(conf.criado_em)})</span></h3>
              <div className="tabela">
                <table>
                  <thead><tr><th>Tributo</th><th className="num">TEU DAS</th><th className="num">Receita</th><th className="num">Diferença</th></tr></thead>
                  <tbody>
                    {cmp.linhas.map((l) => (
                      <tr key={l.codigoTributo}><td>{l.nome}</td><td className="num">{reais(l.nosso.toFixed(2))}</td><td className="num">{reais(l.receita.toFixed(2))}</td><td className="num">{l.diferenca === 0 ? "—" : reais(l.diferenca.toFixed(2))}</td></tr>
                    ))}
                    <tr><td><strong>Total</strong></td><td className="num"><strong>{reais(cmp.totalNosso.toFixed(2))}</strong></td><td className="num"><strong>{reais(cmp.totalReceita.toFixed(2))}</strong></td><td /></tr>
                  </tbody>
                </table>
              </div>
              {cmp.igual ? <div className="msg ok">Bateu tributo a tributo.</div> : <div className="msg alerta">A Receita calculou diferente. Na transmissão valem os valores da Receita. Confira atividades, RBT12 e folha antes.</div>}
              {edita && confValida && enviado && (
                <Formulario acao={transmitirDeclaracao} className="grade" botao={<button type="submit">Transmitir declaração {enviado.declaracao.tipoDeclaracao === 2 ? "retificadora" : "original"}</button>}>
                  <input type="hidden" name="empresa_id" value={empresa.id} />
                  <input type="hidden" name="competencia" value={competencia} />
                  <input type="hidden" name="conferencia_id" value={conf.id} />
                  {!cmp.igual && <label className="check"><input type="checkbox" name="aceito_diferenca" /> Conferi a diferença e quero transmitir com os valores da Receita</label>}
                  <label className="check"><input type="checkbox" name="confirmo" required /> Confirmo a transmissão: ela vai para a Receita e não tem volta (depois, só retificadora)</label>
                </Formulario>
              )}
            </>
          )}

          {trans && (
            <>
              <h3>Declaração transmitida</h3>
              <p className="suave" style={{ marginTop: 0 }}>Nº {trans.numero_declaracao ?? "—"} · {trans.tipo_declaracao === 2 ? "retificadora" : "original"} · em {quando(trans.transmitida_em)}</p>
              {(trans.mensagens ?? []).filter((m) => /aviso/i.test(m.codigo)).map((m) => <div key={m.codigo + m.texto} className="msg alerta">{m.texto}</div>)}
              <Arquivos l={trans} />
              {edita && (
                <Formulario acao={gerarGuiaDas} className="grade" botao={<button type="submit">Gerar DAS</button>}>
                  <input type="hidden" name="empresa_id" value={empresa.id} />
                  <input type="hidden" name="competencia" value={competencia} />
                  <label>Pagar em (opcional, para DAS em atraso)<input type="date" name="consolidacao" /></label>
                </Formulario>
              )}
            </>
          )}
          {guia && (
            <p>
              <strong>DAS</strong> nº {String(guia.guia?.numeroDocumento ?? "—")} · vence {data8(guia.guia?.dataVencimento)} · total{" "}
              <strong>{reais(String((guia.guia?.valores as { total?: unknown } | undefined)?.total ?? "0"))}</strong>{" "}
              <Arquivos l={guia} />
            </p>
          )}

          {edita && credencial && (
            <details>
              <summary>Consultar uma declaração já feita (pelo número)</summary>
              <p className="suave">Traz de novo o recibo e a declaração em PDF, inclusive de declaração feita no portal do PGDAS-D.</p>
              <Formulario acao={consultarDeclaracao} className="grade" botao={<button type="submit" className="secundario">Consultar</button>}>
                <input type="hidden" name="empresa_id" value={empresa.id} />
                <input type="hidden" name="competencia" value={competencia} />
                <label>Número da declaração (17 dígitos)<input name="numero" inputMode="numeric" required /></label>
              </Formulario>
            </details>
          )}

          {linhas.length > 0 && (
            <details>
              <summary>Histórico com a Receita neste mês ({linhas.length})</summary>
              <div className="tabela">
                <table>
                  <thead><tr><th>Quando</th><th>O quê</th><th>Resultado</th><th>Arquivos</th></tr></thead>
                  <tbody>
                    {linhas.map((l) => (
                      <tr key={l.id}>
                        <td>{quando(l.criado_em)}</td>
                        <td>{OPERACAO[l.operacao] ?? l.operacao}{l.numero_declaracao ? ` · nº ${l.numero_declaracao}` : ""}</td>
                        <td>{l.situacao === "ok" ? "ok" : <span style={{ color: "var(--erro)" }}>{l.erro ?? "erro"}</span>}</td>
                        <td><Arquivos l={l} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
