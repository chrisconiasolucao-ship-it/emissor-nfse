import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { eDono } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { asaas } from "@/lib/cobranca/asaas";
import { empresasQueEmitem } from "@/lib/cobranca/contagem";
import { emiteAte, faixaPara, faturaAtrasada, JUROS_MES, maisAtrasada, MULTA_ATRASO, numeroDaFaixa, passouDaFaixa, rotuloFatura, textoDaFaixa, TOLERANCIA_DIAS, travada, VALOR_EMPRESA, valorNaFaixa, vencimentoSugerido, type Faixa, type Fatura, type FaixaContratada } from "@/lib/cobranca/regras";
import { config } from "@/lib/config";
import { documento } from "@/lib/formato";
import { dinheiro, reais, somar } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { cobrarEmpresa, cobrarEscritorio, conferirCobranca, mudarFaixa, mudarRegras, mudarValor, pararCobranca, salvarFaixas } from "./actions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const hojeSP = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const data = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");
const campoValor = (v: string | number) => reais(v).replace("R$ ", "");

type Conta = { id: string; nome: string; tipo: string; documento: string | null; email: string | null; telefone: string | null; situacao: string; cortesia_ate: string | null };
type Empresa = { id: string; conta_id: string; razao_social: string; cnpj: string; ativa: boolean };
type Usuario = { empresa_id: string | null; nome: string | null; email: string | null; papel: string };
type Cobranca = {
  id: string; conta_id: string; tipo: "empresa" | "escritorio"; situacao: string; pagador_nome: string; pagador_email: string; valor: string | number; primeiro_vencimento: string;
  limite_empresas: number | null; valor_base: string | number | null; valor_extra: string | number | null;
  trava_atraso: boolean; tolerancia_dias: number; prazo_ate: string | null; cobranca_empresa: { empresa_id: string }[]; cobranca_fatura: Fatura[];
};

function situacaoDe(c: Cobranca, hoje: string): { rotulo: string; selo: string } {
  if (c.situacao === "criando") return { rotulo: "Incompleta", selo: "rejeitada" };
  const f = maisAtrasada(c.cobranca_fatura);
  if (!f) return { rotulo: "Em dia", selo: "autorizada" };
  if (travada(c, c.cobranca_fatura, hoje)) return { rotulo: "Emissão parada", selo: "rejeitada" };
  return { rotulo: c.trava_atraso ? `Atrasada, emite até ${data(emiteAte(c, f))}` : "Atrasada, não trava", selo: "na_fila" };
}

/** Campos de quem paga, comuns às duas formas. */
function CamposPagador({ nome, email, telefone, vencimento }: { nome: string; email: string; telefone: string; vencimento: string }) {
  return (
    <>
      <label>Nome de quem paga<input name="nome" required defaultValue={nome} /></label>
      <label>E-mail que recebe a cobrança<input name="email" type="email" required defaultValue={email} /></label>
      <label>WhatsApp ou telefone (opcional)<input name="telefone" defaultValue={telefone} /></label>
      <label>1º vencimento<input name="vencimento" type="date" required defaultValue={vencimento} /></label>
    </>
  );
}
const Trava = ({ marcada = true, escritorio = false }: { marcada?: boolean; escritorio?: boolean }) => (
  <label className="largo"><input type="checkbox" name="trava" defaultChecked={marcada} /> Parar de emitir depois de {TOLERANCIA_DIAS} dias de atraso ({escritorio ? "todas as empresas do escritório, menos as que pagam a própria mensalidade" : "só esta empresa"})</label>
);

const contratada = (c: Cobranca): FaixaContratada | null => (c.limite_empresas === null || c.valor_base === null ? null : { limite_empresas: c.limite_empresas, valor_base: c.valor_base, valor_extra: c.valor_extra });
const quantas = (n: number) => `${n} ${n === 1 ? "empresa" : "empresas"}`;

function EscolherFaixa({ faixas, atual }: { faixas: Faixa[]; atual: number | undefined }) {
  return (
    <label className="escolher-faixa">Faixa
      <select name="faixa" required defaultValue={atual ?? ""}>
        {atual === undefined && <option value="">Escolha</option>}
        {faixas.map((f, i) => <option key={f.ate_empresas} value={f.ate_empresas}>{textoDaFaixa(f, i + 1)}</option>)}
      </select>
    </label>
  );
}

/** Mensalidade do escritório: faixa, quantas empresas contam hoje e o que fazer se passou do limite. */
function CobrancaEscritorio({ c, contam, faixas, hoje }: { c: Cobranca; contam: Empresa[]; faixas: Faixa[]; hoje: string }) {
  const s = situacaoDe(c, hoje);
  const f = contratada(c);
  const numero = f ? numeroDaFaixa(faixas, f.limite_empresas) : null;
  const sugerida = faixaPara(faixas, contam.length);
  const certo = f ? valorNaFaixa(f, contam.length) : null;
  const passou = f !== null && passouDaFaixa(f, contam.length);
  return (
    <div className="bloco-cobranca">
      <div className="cab"><strong>O escritório paga {reais(c.valor)} por mês{f ? ` · ${numero ? `Faixa ${numero}, ` : ""}até ${quantas(f.limite_empresas)}` : ""}</strong><span className={`selo ${s.selo}`}>{s.rotulo}</span></div>
      <p className="suave">{contam.length === 0 ? "Nenhuma empresa contando ainda: contam as que já emitiram alguma nota pelo sistema." : `${contam.length === 1 ? "1 empresa contando" : `${contam.length} empresas contando`}: ${contam.map((e) => e.razao_social).join(", ")}.`}</p>
      {passou && (
        <div className="msg alerta">
          Passou do limite da faixa: {contam.length} de {f.limite_empresas}. A emissão não para.{" "}
          {sugerida ? `Para essa quantidade é a Faixa ${numeroDaFaixa(faixas, sugerida.ate_empresas)}: combine com o escritório e mude em Ver faturas e mudar.` : "Nenhuma faixa cobre essa quantidade: cadastre uma maior ou o valor por empresa extra."}
        </div>
      )}
      {c.situacao === "ativa" && f && !passou && certo !== dinheiro(c.valor) && (
        <div className="msg alerta">
          Pelas empresas de hoje o valor é {reais(certo)}{contam.length > f.limite_empresas ? ` (${quantas(contam.length - f.limite_empresas)} acima do limite, ${reais(f.valor_extra)} cada)` : ""}, e a cobrança está em {reais(c.valor)}. Atualizar cancela o Pix Automático de quem autorizou.
          <Formulario acao={mudarFaixa} className="em-linha" botao={<button type="submit" className="mini secundario">Atualizar para {reais(certo)}</button>}>
            <input type="hidden" name="cobranca_id" value={c.id} /><input type="hidden" name="manter" value="on" />
          </Formulario>
        </div>
      )}
      <DetalhesCobranca c={c} faixas={faixas} sugerida={sugerida} />
    </div>
  );
}

/** Cobrança que já existe: faturas, conferir, valor, prazo e encerrar. */
function DetalhesCobranca({ c, faixas = [], sugerida = null }: { c: Cobranca; faixas?: Faixa[]; sugerida?: Faixa | null }) {
  const f = contratada(c);
  const naTabela = faixas.some((x) => x.ate_empresas === c.limite_empresas) ? c.limite_empresas! : undefined;
  const marcada = f && naTabela && (!sugerida || sugerida.ate_empresas <= naTabela) ? naTabela : sugerida?.ate_empresas ?? naTabela;
  const id = <input type="hidden" name="cobranca_id" value={c.id} />;
  const faturas = [...c.cobranca_fatura].sort((a, b) => b.vencimento.localeCompare(a.vencimento)).slice(0, 12);
  return (
    <details className="mais-usuario">
      <summary>Ver faturas e mudar</summary>
      <p className="suave">Quem paga: {c.pagador_nome} · {c.pagador_email}</p>
      <Formulario acao={conferirCobranca} className="em-linha" botao={<button type="submit" className="mini secundario">{c.situacao === "criando" ? "Tentar de novo" : "Conferir no Asaas"}</button>}>{id}</Formulario>
      {c.situacao === "ativa" && (
        <>
          <div className="tabela sem-borda">
            <table>
              <thead><tr><th>Vencimento</th><th>Valor</th><th>Situação</th><th>Fatura</th></tr></thead>
              <tbody>
                {faturas.length === 0 && <tr><td colSpan={4} className="suave">A 1ª fatura (vence em {data(c.primeiro_vencimento)}) ainda não apareceu. Clique em Conferir no Asaas em alguns minutos.</td></tr>}
                {faturas.map((f) => (
                  <tr key={f.asaas_id}>
                    <td>{data(f.vencimento)}</td>
                    <td>{reais(f.valor)}</td>
                    <td>{rotuloFatura(f.situacao)}{f.pago_em ? ` em ${data(f.pago_em)}` : ""}</td>
                    <td>{f.link && f.situacao !== "DELETED" ? <a href={f.link} target="_blank" rel="noopener noreferrer">Abrir</a> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>{c.tipo === "escritorio" ? "Faixa" : "Valor"}</h3>
          <p className="suave">Mudar o valor cancela o Pix Automático de quem autorizou: o cliente precisa autorizar de novo.</p>
          {c.tipo === "escritorio" ? (
            <Formulario acao={mudarFaixa} className="grade" botao={<button type="submit" className="secundario">Mudar faixa</button>}>
              {id}
              <EscolherFaixa faixas={faixas} atual={marcada} />
              <label>Valor combinado (vazio = o da faixa)<input name="valor" inputMode="decimal" /></label>
              <label className="largo"><input type="checkbox" name="geradas" /> Mudar também as cobranças já geradas e ainda não pagas</label>
            </Formulario>
          ) : (
            <Formulario acao={mudarValor} className="grade" botao={<button type="submit" className="secundario">Mudar valor</button>}>
              {id}
              <label>Valor por mês (R$)<input name="valor" inputMode="decimal" required defaultValue={campoValor(c.valor)} /></label>
              <label className="largo"><input type="checkbox" name="geradas" /> Mudar também as cobranças já geradas e ainda não pagas</label>
            </Formulario>
          )}
          <h3>Atraso</h3>
          <Formulario acao={mudarRegras} className="grade" botao={<button type="submit" className="secundario">Salvar regra de atraso</button>}>
            {id}
            <Trava marcada={c.trava_atraso} escritorio={c.tipo === "escritorio"} />
            <label>Prazo combinado: emite até (opcional)<input name="prazo_ate" type="date" defaultValue={c.prazo_ate ?? ""} /></label>
          </Formulario>
        </>
      )}
      <h3>Parar de cobrar</h3>
      <Formulario acao={pararCobranca} className="grade" botao={<button type="submit" className="secundario">Parar de cobrar</button>}>
        {id}
        <label className="largo"><input type="checkbox" name="confirmo" /> Confirmo: o Asaas apaga as cobranças em aberto e atrasadas, e a emissão fica liberada sem cobrança</label>
      </Formulario>
    </details>
  );
}

/** Dono do produto: quem paga cada empresa, faixas do escritório e situação dos pagamentos. */
export default async function Cobranca() {
  const perfil = await perfilAtual();
  if (!eDono(perfil)) redirect("/painel");
  const db = supabaseAdmin();
  const hoje = hojeSP();
  const [r1, r2, r3, r4, r5, emitem] = await Promise.all([
    db.from("conta").select("id, nome, tipo, documento, email, telefone, situacao, cortesia_ate").neq("situacao", "encerrada").order("nome"),
    db.from("empresa").select("id, conta_id, razao_social, cnpj, ativa").order("razao_social"),
    db.from("perfil_usuario").select("empresa_id, nome, email, papel").eq("ativo", true).eq("papel", "cliente_admin"),
    db.from("cobranca_faixa").select("ate_empresas, valor, valor_extra").order("ate_empresas"),
    db.from("cobranca").select("*, cobranca_empresa(empresa_id), cobranca_fatura(asaas_id, situacao, valor, vencimento, pago_em, link)").neq("situacao", "cancelada"),
    empresasQueEmitem(db).catch(() => null),
  ]);
  if (r4.error || r5.error || !emitem) {
    return <><div className="cab"><h1>Cobrança</h1></div><div className="msg alerta">Falta preparar o banco: rode os SQL 0045_cobranca.sql e 0046_faixas_cobranca.sql no Supabase e abra esta tela de novo.</div></>;
  }
  if (r1.error || r2.error || r3.error) throw new Error((r1.error ?? r2.error ?? r3.error)!.message);
  const contas = r1.data as Conta[];
  const empresas = r2.data as Empresa[];
  const admins = r3.data as Usuario[];
  const faixas = r4.data as Faixa[];
  const cobrancas = r5.data as unknown as Cobranca[];
  // quem paga a própria mensalidade; as demais empresas da conta seguem a do escritório, se houver
  const daEmpresa = new Map(cobrancas.filter((c) => c.tipo === "empresa").flatMap((c) => c.cobranca_empresa.map((x) => [x.empresa_id, c] as const)));
  let ligacao: string | null = null;
  try { asaas(); } catch (e) { ligacao = e instanceof Error ? e.message : String(e); }
  const semAviso = !config().ASAAS_WEBHOOK_TOKEN;
  const ativas = cobrancas.filter((c) => c.situacao === "ativa");
  const sem = empresas.filter((e) => e.ativa && !daEmpresa.has(e.id) && contas.some((c) => c.id === e.conta_id) && !cobrancas.some((c) => c.tipo === "escritorio" && c.conta_id === e.conta_id)).length;
  const linhasFaixa = [...faixas, ...Array.from({ length: Math.max(1, 4 - faixas.length) }, () => null)];
  return (
    <>
      <div className="cab">
        <div>
          <h1>Cobrança</h1>
          <p>Você escolhe quem paga, empresa por empresa. Quem está <strong>sem cobrança</strong> não recebe nada e nunca trava por pagamento. O cliente paga na página do Asaas, por Pix, boleto ou cartão. Depois do vencimento, o Asaas soma multa de {MULTA_ATRASO}% e juros de {JUROS_MES}% ao mês.</p>
        </div>
      </div>
      {ligacao && <div className="msg alerta">{ligacao} Até lá dá para cadastrar as faixas, mas não para cobrar.</div>}
      {!ligacao && semAviso && <div className="msg alerta">Falta o aviso de pagamento do Asaas (ASAAS_WEBHOOK_TOKEN). Sem ele, o pagamento só aparece na conferência da madrugada ou em Conferir no Asaas.</div>}

      <div className="indicadores">
        <div className="indicador destaque"><span className="rot">Mensalidades por mês</span><span className="val">{reais(somar(...ativas.map((c) => String(c.valor))))}</span><span className="sub">{ativas.length} {ativas.length === 1 ? "cobrança ativa" : "cobranças ativas"}</span></div>
        <div className="indicador fila"><span className="rot">Atrasadas</span><span className="val">{ativas.filter((c) => c.cobranca_fatura.some(faturaAtrasada)).length}</span></div>
        <div className="indicador erro"><span className="rot">Com a emissão parada</span><span className="val">{ativas.filter((c) => travada(c, c.cobranca_fatura, hoje)).length}</span></div>
        <div className="indicador"><span className="rot">Empresas sem cobrança</span><span className="val">{sem}</span></div>
      </div>

      <section className="cartao">
        <h2>Faixas do escritório</h2>
        <p className="suave">Valor por mês quando o escritório paga pelos clientes dele. Contam sozinhas as empresas ativas que já emitiram alguma nota pelo sistema, menos as que pagam a própria mensalidade. Mudar aqui não muda quem já paga. Para tirar uma faixa, apague os dois campos.</p>
        <Formulario acao={salvarFaixas} className="grade" botao={<button type="submit" className="secundario">Salvar faixas</button>}>
          {linhasFaixa.map((f, i) => (
            <fieldset key={f ? `f${f.ate_empresas}` : `n${i}`} className="modulo-conta">
              <strong>Faixa {i + 1}</strong>
              <label>Até quantas empresas<input name="ate" type="number" min={1} defaultValue={f?.ate_empresas ?? ""} /></label>
              <label>Valor por mês (R$)<input name="faixa_valor" inputMode="decimal" defaultValue={f ? campoValor(f.valor) : ""} /></label>
            </fieldset>
          ))}
          <label className="largo extra-faixa">Acima da última faixa: valor por empresa extra (R$, opcional)<input name="valor_extra" inputMode="decimal" defaultValue={faixas.at(-1)?.valor_extra ? campoValor(faixas.at(-1)!.valor_extra!) : ""} /></label>
        </Formulario>
      </section>

      {contas.map((c) => {
        const minhas = empresas.filter((e) => e.conta_id === c.id && (e.ativa || daEmpresa.has(e.id)));
        const doEscritorio = cobrancas.find((x) => x.conta_id === c.id && x.tipo === "escritorio") ?? null;
        const contam = minhas.filter((e) => emitem.has(e.id) && !daEmpresa.has(e.id));
        const venc = vencimentoSugerido(c.cortesia_ate, hoje);
        return (
          <section className="cartao" key={c.id}>
            <div className="cab" style={{ marginBottom: 8 }}>
              <div>
                <h2 style={{ margin: 0 }}>{c.nome}</h2>
                <span className="suave">{c.tipo === "empresario" ? "Empresa direta" : "Escritório"} · {minhas.length} {minhas.length === 1 ? "empresa" : "empresas"}{c.situacao === "teste" ? ` · em cortesia ${c.cortesia_ate ? `até ${data(c.cortesia_ate)}` : "sem data de fim"}` : c.situacao === "suspensa" ? " · suspensa" : ""}</span>
              </div>
            </div>
            {c.situacao === "teste" && <p className="suave">Ao ligar a 1ª cobrança, a conta passa de Cortesia para Ativa: as outras empresas dela continuam emitindo sem cobrança até você decidir.</p>}
            {c.situacao === "suspensa" && <div className="msg alerta">Conta suspensa: ninguém dela emite, nem quem paga. Mude a situação em Contas e acessos antes de cobrar.</div>}
            {doEscritorio && <CobrancaEscritorio c={doEscritorio} contam={contam} faixas={faixas} hoje={hoje} />}
            {!doEscritorio && c.tipo !== "empresario" && minhas.length > 0 && (
              <details className="mais-usuario">
                <summary>Cobrar o escritório</summary>
                {faixas.length === 0 ? <p className="suave">Cadastre antes as Faixas do escritório, no alto desta tela.</p> : (
                  <>
                    <p className="suave">Uma mensalidade só, paga pelo escritório. Hoje {contam.length === 1 ? "conta 1 empresa" : `contam ${contam.length} empresas`} que já {contam.length === 1 ? "emitiu" : "emitiram"} nota pelo sistema. As próximas entram sozinhas.</p>
                    <Formulario acao={cobrarEscritorio} className="grade" botao={<button type="submit">Criar cobrança do escritório</button>}>
                      <input type="hidden" name="conta_id" value={c.id} />
                      <EscolherFaixa faixas={faixas} atual={faixaPara(faixas, contam.length)?.ate_empresas} />
                      <label>Valor combinado (vazio = o da faixa)<input name="valor" inputMode="decimal" /></label>
                      <CamposPagador nome={c.nome} email={c.email ?? ""} telefone={c.telefone ?? ""} vencimento={venc} />
                      <label>CNPJ ou CPF do escritório<input name="documento" inputMode="numeric" required defaultValue={documento(c.documento)} /></label>
                      <Trava escritorio />
                    </Formulario>
                  </>
                )}
              </details>
            )}
            {minhas.length === 0 ? <p className="suave">Nenhuma empresa cadastrada nesta conta.</p> : (
              <div className="tabela sem-borda">
                <table>
                  <thead><tr><th>Empresa</th><th>Quem paga</th><th>Situação</th></tr></thead>
                  <tbody>
                    {minhas.map((e) => {
                      const k = daEmpresa.get(e.id);
                      const adm = admins.find((u) => u.empresa_id === e.id);
                      const s = k ? situacaoDe(k, hoje) : null;
                      const conta = emitem.has(e.id);
                      return (
                        <tr key={e.id}>
                          <td>{e.razao_social}<span className="suave">{documento(e.cnpj)}{e.ativa ? "" : " · desativada"}</span></td>
                          <td>
                            {!k ? (
                              <details className="mais-usuario">
                                <summary>{doEscritorio ? `O escritório · ${conta ? "conta na faixa" : "ainda não conta"}` : "Sem cobrança"} · Cobrar esta empresa</summary>
                                {doEscritorio && <p className="suave">Se ela passar a pagar a própria mensalidade, deixa de contar na faixa do escritório.</p>}
                                <Formulario acao={cobrarEmpresa} className="grade" botao={<button type="submit">Criar cobrança da empresa</button>}>
                                  <input type="hidden" name="empresa_id" value={e.id} />
                                  <CamposPagador nome={e.razao_social} email={adm?.email ?? (c.tipo === "empresario" ? c.email ?? "" : "")} telefone={c.tipo === "empresario" ? c.telefone ?? "" : ""} vencimento={venc} />
                                  <label>Valor por mês (R$)<input name="valor" inputMode="decimal" required defaultValue={campoValor(VALOR_EMPRESA)} /></label>
                                  <Trava />
                                </Formulario>
                              </details>
                            ) : (
                              <><strong>A empresa, {reais(k.valor)} por mês</strong><DetalhesCobranca c={k} /></>
                            )}
                          </td>
                          <td>{s ? <span className={`selo ${s.selo}`}>{s.rotulo}</span> : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
