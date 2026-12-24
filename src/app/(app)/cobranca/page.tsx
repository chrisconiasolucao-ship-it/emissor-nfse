import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { eDono } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { asaas } from "@/lib/cobranca/asaas";
import { emiteAte, faixaPara, faturaAtrasada, JUROS_MES, maisAtrasada, MULTA_ATRASO, rotuloFatura, TOLERANCIA_DIAS, travada, VALOR_EMPRESA, vencimentoSugerido, type Faixa, type Fatura } from "@/lib/cobranca/regras";
import { config } from "@/lib/config";
import { documento } from "@/lib/formato";
import { reais, somar } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { cobrarEmpresa, cobrarEscritorio, conferirCobranca, mudarEmpresas, mudarRegras, mudarValor, pararCobranca, salvarFaixas } from "./actions";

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
const Trava = ({ marcada = true }: { marcada?: boolean }) => (
  <label className="largo"><input type="checkbox" name="trava" defaultChecked={marcada} /> Parar de emitir depois de {TOLERANCIA_DIAS} dias de atraso (só as empresas desta cobrança)</label>
);

/** Cobrança que já existe: faturas, conferir, valor, prazo e encerrar. */
function DetalhesCobranca({ c, empresas, sugerido }: { c: Cobranca; empresas: Empresa[]; sugerido: Faixa | null }) {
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
          {c.tipo === "escritorio" && (
            <>
              <h3>Empresas que o escritório paga</h3>
              <Formulario acao={mudarEmpresas} className="grade" botao={<button type="submit" className="secundario">Salvar empresas</button>}>
                {id}
                <ListaEmpresas empresas={empresas} marcadas={c.cobranca_empresa.map((x) => x.empresa_id)} />
              </Formulario>
            </>
          )}
          <h3>Valor</h3>
          <p className="suave">Mudar o valor cancela o Pix Automático de quem autorizou: o cliente precisa autorizar de novo.{sugerido ? ` Pela faixa, o valor seria ${reais(sugerido.valor)}.` : ""}</p>
          <Formulario acao={mudarValor} className="grade" botao={<button type="submit" className="secundario">Mudar valor</button>}>
            {id}
            <label>Valor por mês (R$)<input name="valor" inputMode="decimal" required defaultValue={campoValor(c.valor)} /></label>
            <label className="largo"><input type="checkbox" name="geradas" /> Mudar também as cobranças já geradas e ainda não pagas</label>
          </Formulario>
          <h3>Atraso</h3>
          <Formulario acao={mudarRegras} className="grade" botao={<button type="submit" className="secundario">Salvar regra de atraso</button>}>
            {id}
            <Trava marcada={c.trava_atraso} />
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

function ListaEmpresas({ empresas, marcadas }: { empresas: Empresa[]; marcadas: string[] }) {
  return (
    <fieldset className="largo lista-cobranca">
      {empresas.map((e) => <label key={e.id}><input type="checkbox" name="empresa" value={e.id} defaultChecked={marcadas.includes(e.id)} /> {e.razao_social} · {documento(e.cnpj)}</label>)}
    </fieldset>
  );
}

/** Dono do produto: quem paga cada empresa, faixas do escritório e situação dos pagamentos. */
export default async function Cobranca() {
  const perfil = await perfilAtual();
  if (!eDono(perfil)) redirect("/painel");
  const db = supabaseAdmin();
  const hoje = hojeSP();
  const [r1, r2, r3, r4, r5] = await Promise.all([
    db.from("conta").select("id, nome, tipo, documento, email, telefone, situacao, cortesia_ate").neq("situacao", "encerrada").order("nome"),
    db.from("empresa").select("id, conta_id, razao_social, cnpj, ativa").order("razao_social"),
    db.from("perfil_usuario").select("empresa_id, nome, email, papel").eq("ativo", true).eq("papel", "cliente_admin"),
    db.from("cobranca_faixa").select("ate_empresas, valor").order("ate_empresas"),
    db.from("cobranca").select("*, cobranca_empresa(empresa_id), cobranca_fatura(asaas_id, situacao, valor, vencimento, pago_em, link)").neq("situacao", "cancelada"),
  ]);
  if (r4.error || r5.error) {
    return <><div className="cab"><h1>Cobrança</h1></div><div className="msg alerta">Falta preparar o banco: rode o SQL 0045_cobranca.sql no Supabase e abra esta tela de novo.</div></>;
  }
  if (r1.error || r2.error || r3.error) throw new Error((r1.error ?? r2.error ?? r3.error)!.message);
  const contas = r1.data as Conta[];
  const empresas = r2.data as Empresa[];
  const admins = r3.data as Usuario[];
  const faixas = r4.data as Faixa[];
  const cobrancas = r5.data as unknown as Cobranca[];
  const daEmpresa = new Map(cobrancas.flatMap((c) => c.cobranca_empresa.map((x) => [x.empresa_id, c] as const)));
  let ligacao: string | null = null;
  try { asaas(); } catch (e) { ligacao = e instanceof Error ? e.message : String(e); }
  const semAviso = !config().ASAAS_WEBHOOK_TOKEN;
  const ativas = cobrancas.filter((c) => c.situacao === "ativa");
  const sem = empresas.filter((e) => e.ativa && !daEmpresa.has(e.id) && contas.some((c) => c.id === e.conta_id)).length;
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
        <p className="suave">Valor por mês quando o escritório paga pelos clientes dele. Mudar aqui não muda quem já paga. Para tirar uma faixa, apague os dois campos.</p>
        <Formulario acao={salvarFaixas} className="grade" botao={<button type="submit" className="secundario">Salvar faixas</button>}>
          {linhasFaixa.map((f, i) => (
            <fieldset key={f ? `f${f.ate_empresas}` : `n${i}`} className="modulo-conta">
              <label>Até quantas empresas<input name="ate" type="number" min={1} defaultValue={f?.ate_empresas ?? ""} /></label>
              <label>Valor por mês (R$)<input name="faixa_valor" inputMode="decimal" defaultValue={f ? campoValor(f.valor) : ""} /></label>
            </fieldset>
          ))}
        </Formulario>
      </section>

      {contas.map((c) => {
        const minhas = empresas.filter((e) => e.conta_id === c.id && (e.ativa || daEmpresa.has(e.id)));
        const doEscritorio = cobrancas.find((x) => x.conta_id === c.id && x.tipo === "escritorio") ?? null;
        const livres = minhas.filter((e) => !daEmpresa.has(e.id));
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
            {doEscritorio && (
              <div className="bloco-cobranca">
                <div className="cab"><strong>O escritório paga {reais(doEscritorio.valor)} por mês por {doEscritorio.cobranca_empresa.length} {doEscritorio.cobranca_empresa.length === 1 ? "empresa" : "empresas"}</strong><span className={`selo ${situacaoDe(doEscritorio, hoje).selo}`}>{situacaoDe(doEscritorio, hoje).rotulo}</span></div>
                <DetalhesCobranca c={doEscritorio} empresas={minhas.filter((e) => !daEmpresa.has(e.id) || daEmpresa.get(e.id) === doEscritorio)} sugerido={faixaPara(faixas, doEscritorio.cobranca_empresa.length)} />
              </div>
            )}
            {!doEscritorio && c.tipo !== "empresario" && livres.length > 0 && (
              <details className="mais-usuario">
                <summary>Cobrar o escritório</summary>
                <p className="suave">Uma mensalidade só, paga pelo escritório. Marque as empresas que entram nela; as outras ficam como estão.</p>
                <Formulario acao={cobrarEscritorio} className="grade" botao={<button type="submit">Criar cobrança do escritório</button>}>
                  <input type="hidden" name="conta_id" value={c.id} />
                  <ListaEmpresas empresas={livres} marcadas={[]} />
                  <CamposPagador nome={c.nome} email={c.email ?? ""} telefone={c.telefone ?? ""} vencimento={venc} />
                  <label>CNPJ ou CPF do escritório<input name="documento" inputMode="numeric" required defaultValue={documento(c.documento)} /></label>
                  <label>Valor por mês (vazio = o da faixa)<input name="valor" inputMode="decimal" /></label>
                  <Trava />
                </Formulario>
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
                      return (
                        <tr key={e.id}>
                          <td>{e.razao_social}<span className="suave">{documento(e.cnpj)}{e.ativa ? "" : " · desativada"}</span></td>
                          <td>
                            {!k ? (
                              <details className="mais-usuario">
                                <summary>Sem cobrança · Cobrar esta empresa</summary>
                                <Formulario acao={cobrarEmpresa} className="grade" botao={<button type="submit">Criar cobrança da empresa</button>}>
                                  <input type="hidden" name="empresa_id" value={e.id} />
                                  <CamposPagador nome={e.razao_social} email={adm?.email ?? (c.tipo === "empresario" ? c.email ?? "" : "")} telefone={c.tipo === "empresario" ? c.telefone ?? "" : ""} vencimento={venc} />
                                  <label>Valor por mês (R$)<input name="valor" inputMode="decimal" required defaultValue={campoValor(VALOR_EMPRESA)} /></label>
                                  <Trava />
                                </Formulario>
                              </details>
                            ) : k.tipo === "escritorio" ? "O escritório" : (
                              <><strong>A empresa, {reais(k.valor)} por mês</strong><DetalhesCobranca c={k} empresas={[]} sugerido={null} /></>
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
