import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { eDono } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { documento } from "@/lib/formato";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MODULOS } from "@/lib/modulos";
import { situacaoDoTeste } from "@/lib/teste-emissao";
import { telefoneWhatsApp } from "@/lib/envio/mensagens";
import { PAPEL_ESCRITORIO } from "@/lib/auth/usuarios-conta";
import { adicionarUsuarioConta, alterarModulos, alterarSituacao, alterarUsuarioConta, criarConta, decidirPedido, decidirTroca, novoLink } from "./actions";

export const dynamic = "force-dynamic";

const SITUACAO: Record<string, { rotulo: string; selo: string }> = {
  teste: { rotulo: "Cortesia", selo: "na_fila" },
  ativa: { rotulo: "Ativa", selo: "autorizada" },
  suspensa: { rotulo: "Suspensa", selo: "rejeitada" },
  encerrada: { rotulo: "Encerrada", selo: "cancelada" },
};
const data = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR") : "sem data de fim");
/** Telefone com link para abrir a conversa no WhatsApp (quando o número é válido). */
function Fone({ numero }: { numero: string | null }) {
  if (!numero) return null;
  const wa = telefoneWhatsApp(numero);
  return wa ? <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" title="Abrir no WhatsApp">{numero}</a> : <>{numero}</>;
}
const papelDe = (papel: string) =>
  PAPEL_ESCRITORIO[papel as keyof typeof PAPEL_ESCRITORIO] ?? (papel === "cliente_admin" ? "Administrador de uma empresa" : "Usuário de uma empresa");
const trintaDiasAtras = () => new Date(Date.now() - 30 * 86400_000).toISOString();
const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

type Conta = { id: string; nome: string; tipo: string; documento: string | null; email: string | null; telefone: string | null; situacao: string; cortesia_ate: string | null; criado_em: string };
type Usuario = { usuario_id: string; conta_id: string; nome: string | null; email: string | null; papel: string; ativo: boolean };

/** Dono do produto: quem tem acesso ao emissor, em que situação, e convite para o grupo fechado. */
export default async function Contas() {
  const perfil = await perfilAtual();
  if (!eDono(perfil)) redirect("/painel");
  const admin = supabaseAdmin();
  const [{ data: contas }, { data: empresas }, { data: usuarios }, { data: pedidos }, { data: mods }] = await Promise.all([
    admin.from("conta").select("id, nome, tipo, documento, email, telefone, situacao, cortesia_ate, criado_em").order("criado_em"),
    admin.from("empresa").select("conta_id, ativa"),
    admin.from("perfil_usuario").select("usuario_id, conta_id, nome, email, papel, ativo").order("nome"),
    admin.from("pedido_acesso").select("id, tipo, nome_conta, documento, responsavel, email, telefone, mensagem, criado_em").eq("situacao", "pendente").order("criado_em"),
    admin.from("conta_modulo").select("conta_id, modulo, liberado, ate"),
  ]);
  // teste grátis da emissão (0049); sem o SQL ainda, a lista vem vazia
  const { data: testes } = await admin.from("teste_emissao").select("conta_id, ate");
  const testeDe = (conta: string) => {
    const s = situacaoDoTeste((mods ?? []).filter((m) => m.conta_id === conta), (testes ?? []).find((t) => t.conta_id === conta)?.ate ?? null, hoje());
    return s.tipo === "testando" ? ` · testando a emissão até ${data(s.ate)}` : s.tipo === "terminou" ? ` · teste da emissão terminou em ${data(s.ate)}, sem contratar` : "";
  };
  // trocas de escritório (0037): abertas, e as resolvidas nos últimos 30 dias
  const desde = trintaDiasAtras();
  const { data: trocas } = await admin.from("troca_escritorio")
    .select("id, cnpj, situacao, como, pedido_em, prazo_em, contestada_em, resolvida_em, conta_origem_id, conta_destino_id, empresa_destino_id, origem:empresa_origem_id(razao_social), destino:empresa_destino_id(certificado_uso)")
    .or(`situacao.in.(pendente,contestada,aguardando_dono),resolvida_em.gte.${desde}`)
    .order("pedido_em", { ascending: false });
  const modulo = (conta: string, m: string) => (mods ?? []).find((x) => x.conta_id === conta && x.modulo === m);
  const lista = (contas ?? []) as Conta[];
  const qtdEmpresas = (id: string) => (empresas ?? []).filter((e) => e.conta_id === id && e.ativa).length;
  const doConta = (id: string) => ((usuarios ?? []) as Usuario[]).filter((u) => u.conta_id === id);
  const vencida = (c: Conta) => c.situacao === "teste" && c.cortesia_ate !== null && c.cortesia_ate < hoje();
  return (
    <>
      <div className="cab">
        <div>
          <h1>Contas e acessos</h1>
          <p>Cada conta é um escritório ou um empresário, e só enxerga as próprias empresas. Conta em cortesia emite até a data de fim. Suspensa entra, vê e baixa as notas, mas não emite. Encerrada não entra. Cada conta só vê os módulos marcados; RAD e DAS ainda são ligados empresa por empresa no cadastro da empresa. TEU BUSCA ADN é o acesso só para buscar no ADN e baixar em lote: marque ele e desmarque o Emissor (com o Emissor marcado, a busca já vem junto).</p>
          <p>Cada conta pode ter mais de uma pessoa do escritório: use <strong>+ Adicionar pessoa ao escritório</strong> dentro da conta. <strong>Operador</strong> emite, cancela, importa e baixa as notas de todas as empresas da conta. <strong>Administrador</strong> faz o mesmo e ainda cria usuários dentro das empresas e o cadastro do contador. <strong>Desativar</strong> tira o acesso na hora, sem apagar nada; a conta sempre fica com pelo menos um administrador ativo. Só você vê estas opções.</p>
        </div>
      </div>

      <section className="cartao">
        <h2>Pedidos de acesso {(pedidos ?? []).length > 0 && <span className="selo na_fila">{(pedidos ?? []).length} esperando</span>}</h2>
        <p className="suave">Quem se cadastra na página pública <code>/cadastro</code> aparece aqui. A pessoa já criou a senha no pedido. Ao liberar, a conta é criada em cortesia e ela recebe um e-mail avisando que já pode entrar.</p>
        {(pedidos ?? []).length === 0 && <p className="suave">Nenhum pedido esperando.</p>}
        {(pedidos ?? []).map((p) => (
          <div key={p.id} className="cartao" style={{ marginTop: 8 }}>
            <strong>{p.nome_conta}</strong>
            <span className="suave">{p.documento ? ` · ${documento(p.documento)}` : ""} · pedido em {new Date(p.criado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>
            <p style={{ margin: "4px 0" }}>{p.responsavel} · {p.email} · <Fone numero={p.telefone} /></p>
            {p.mensagem && <p className="suave" style={{ margin: "4px 0" }}>“{p.mensagem}”</p>}
            <div className="acoes">
              <Formulario acao={decidirPedido} className="em-linha" botao={<button type="submit">Liberar acesso</button>}>
                <input type="hidden" name="pedido_id" value={p.id} />
                <input type="hidden" name="decisao" value="aprovar" />
                <label>Tipo <select name="tipo" defaultValue={p.tipo}><option value="escritorio">Escritório</option><option value="empresario">Empresário</option></select></label>
                <label>Acesso <select name="acesso" defaultValue="completo"><option value="completo">Completo (emite)</option><option value="busca">Só buscar no ADN e baixar em lote</option></select></label>
                <label>Dias de cortesia <input name="dias" type="number" min={0} max={365} defaultValue={60} style={{ width: 80 }} /></label>
              </Formulario>
              <Formulario acao={decidirPedido} className="em-linha" botao={<button type="submit" className="secundario">Recusar</button>}>
                <input type="hidden" name="pedido_id" value={p.id} />
                <input type="hidden" name="decisao" value="recusar" />
              </Formulario>
            </div>
          </div>
        ))}
      </section>

      {(trocas ?? []).length > 0 && (
        <section className="cartao">
          <h2>Trocas de escritório {(trocas ?? []).some((t) => t.situacao === "contestada" || t.situacao === "aguardando_dono") && <span className="selo na_fila">sua decisão</span>}</h2>
          <p className="suave">Quando uma conta cadastra uma empresa que já está em outra, o escritório antigo tem 5 dias para liberar ou contestar. Sem resposta, a emissão passa sozinha para o novo se ele usa o certificado da própria empresa. Contestação ou certificado de procurador ficam para você decidir. Quem perde a emissão continua vendo e baixando as notas antigas.</p>
          {(trocas ?? []).map((t) => {
            const nomeConta = (cid: string) => lista.find((c) => c.id === cid)?.nome ?? "conta";
            const razao = (t.origem as unknown as { razao_social: string } | null)?.razao_social ?? "";
            const procurador = (t.destino as unknown as { certificado_uso: string } | null)?.certificado_uso === "procurador";
            const decidir = t.situacao === "contestada" || t.situacao === "aguardando_dono" || t.situacao === "pendente";
            const quando = (d: string | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
            const estado: Record<string, string> = {
              pendente: `esperando o escritório antigo até ${quando(t.prazo_em)}`,
              contestada: `contestada pelo escritório antigo em ${quando(t.contestada_em)}`,
              aguardando_dono: "prazo venceu; o novo emite com certificado de procurador",
              concluida: `passou para o novo em ${quando(t.resolvida_em)}`,
              recusada: `ficou no antigo em ${quando(t.resolvida_em)}`,
            };
            return (
              <div key={t.id} style={{ borderTop: "1px solid var(--borda, #e5e7eb)", padding: "10px 0" }}>
                <strong>{razao}</strong> · CNPJ {documento(t.cnpj)}
                <p style={{ margin: "4px 0" }}>De <strong>{nomeConta(t.conta_origem_id)}</strong> para <strong>{nomeConta(t.conta_destino_id)}</strong>{procurador ? " (certificado de procurador)" : ""} · pedido em {quando(t.pedido_em)} · {estado[t.situacao] ?? t.situacao}</p>
                {decidir && (
                  <div className="acoes">
                    <Formulario acao={decidirTroca} className="em-linha" botao={<button type="submit">Passar para {nomeConta(t.conta_destino_id)}</button>}>
                      <input type="hidden" name="troca_id" value={t.id} />
                      <input type="hidden" name="decisao" value="passar" />
                    </Formulario>
                    <Formulario acao={decidirTroca} className="em-linha" botao={<button type="submit" className="secundario">Manter em {nomeConta(t.conta_origem_id)}</button>}>
                      <input type="hidden" name="troca_id" value={t.id} />
                      <input type="hidden" name="decisao" value="manter" />
                    </Formulario>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className="cartao">
        <h2>Liberar acesso para uma conta nova</h2>
        <p className="suave">A pessoa recebe por e-mail um link para criar a própria senha (o link também aparece aqui, para mandar por WhatsApp se precisar). O link vale uma vez só; se vencer, gere outro na lista abaixo.</p>
        <Formulario acao={criarConta} className="grade" botao={<button type="submit">Criar conta e gerar link</button>}>
          <label>Tipo
            <select name="tipo" defaultValue="escritorio">
              <option value="escritorio">Escritório contábil (várias empresas)</option>
              <option value="empresario">Empresário (a própria empresa)</option>
            </select>
          </label>
          <label>Nome da conta<input name="nome" required placeholder="Ex.: Escritório Silva Contabilidade" /></label>
          <label>CPF ou CNPJ (opcional)<input name="documento" inputMode="numeric" /></label>
          <label>Quem vai entrar<input name="responsavel" required placeholder="Nome da pessoa" /></label>
          <label>E-mail de acesso<input name="email" type="email" required /></label>
          <label>Telefone (opcional)<input name="telefone" /></label>
          <label>Acesso
            <select name="acesso" defaultValue="completo">
              <option value="completo">Completo: TEU EMISSOR NFSE (emite, cancela, busca e baixa)</option>
              <option value="busca">Só buscar no ADN e baixar em lote (TEU BUSCA ADN, sem emitir)</option>
            </select>
          </label>
          <label>Dias de cortesia<input name="dias" type="number" min={0} max={365} defaultValue={60} /></label>
        </Formulario>
      </section>

      {lista.map((c) => {
        const s = SITUACAO[c.situacao] ?? { rotulo: c.situacao, selo: "" };
        const pessoas = doConta(c.id);
        const propria = c.id === perfil.contaId;
        // O telefone fica na conta (veio do pedido de acesso ou do cadastro manual): aparece ao lado
        // do e-mail de quem pediu; se ninguém tiver esse e-mail, aparece no cabeçalho da conta.
        const mesmoEmail = (u: Usuario) => Boolean(c.email && u.email && u.email.toLowerCase() === c.email.toLowerCase());
        const temDono = pessoas.some(mesmoEmail);
        const telefoneDe = (u: Usuario) => (c.telefone && (mesmoEmail(u) || (!temDono && pessoas.length === 1)) ? c.telefone : null);
        const foneNoCabecalho = c.telefone && !pessoas.some((u) => telefoneDe(u));
        return (
          <section className="cartao" key={c.id}>
            <div className="cab" style={{ marginBottom: 8 }}>
              <div>
                <h2 style={{ margin: 0 }}>{c.nome}{propria ? " (sua conta)" : ""}</h2>
                <span className="suave">
                  {c.tipo === "empresario" ? "Empresário" : "Escritório"}{modulo(c.id, "busca")?.liberado && !modulo(c.id, "emissor")?.liberado ? " · só busca no ADN e lote" : ""}{testeDe(c.id)}{c.documento ? ` · ${documento(c.documento)}` : ""} · {qtdEmpresas(c.id)} {qtdEmpresas(c.id) === 1 ? "empresa ativa" : "empresas ativas"} · desde {new Date(c.criado_em).toLocaleDateString("pt-BR")}{foneNoCabecalho && <> · <Fone numero={c.telefone} /></>}
                </span>
              </div>
              <span className={`selo ${vencida(c) ? "rejeitada" : s.selo}`}>
                {s.rotulo}{c.situacao === "teste" ? (vencida(c) ? ` vencida em ${data(c.cortesia_ate)}` : ` até ${data(c.cortesia_ate)}`) : ""}
              </span>
            </div>
            <div className="tabela sem-borda">
              <table>
                <thead><tr><th>Pessoa</th><th>Papel</th><th><span className="so-leitor">Ações</span></th></tr></thead>
                <tbody>
                  {pessoas.length === 0 && <tr><td colSpan={3} className="suave">Ninguém com acesso.</td></tr>}
                  {pessoas.map((u) => (
                    <tr key={u.usuario_id}>
                      <td>{u.nome ?? "—"}<span className="suave">{u.email}{telefoneDe(u) && <> · <Fone numero={telefoneDe(u)} /></>}{u.ativo ? "" : " · inativo"}</span></td>
                      <td>
                        {u.papel.startsWith("escritorio") && u.usuario_id !== perfil.usuarioId ? (
                          <Formulario acao={alterarUsuarioConta} className="em-linha" botao={<button type="submit" className="mini secundario">Trocar</button>}>
                            <input type="hidden" name="usuario_id" value={u.usuario_id} />
                            <input type="hidden" name="acao" value="papel" />
                            <select name="papel" defaultValue={u.papel} aria-label={`Papel de ${u.nome ?? u.email}`}>
                              <option value="escritorio_admin">{PAPEL_ESCRITORIO.escritorio_admin}</option>
                              <option value="escritorio_operador">{PAPEL_ESCRITORIO.escritorio_operador}</option>
                            </select>
                          </Formulario>
                        ) : papelDe(u.papel)}
                      </td>
                      <td className="num">
                        {u.ativo && (
                          <Formulario acao={novoLink} className="em-linha" botao={<button type="submit" className="mini secundario">Gerar link de senha</button>}>
                            <input type="hidden" name="usuario_id" value={u.usuario_id} />
                          </Formulario>
                        )}
                        {u.usuario_id !== perfil.usuarioId && (
                          <Formulario acao={alterarUsuarioConta} className="em-linha" botao={<button type="submit" className="mini secundario">{u.ativo ? "Desativar" : "Reativar"}</button>}>
                            <input type="hidden" name="usuario_id" value={u.usuario_id} />
                            <input type="hidden" name="acao" value={u.ativo ? "desativar" : "reativar"} />
                          </Formulario>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details className="mais-usuario">
              <summary>+ Adicionar pessoa ao escritório</summary>
              <p className="suave">A pessoa entra nesta conta, vê todas as empresas dela e recebe por e-mail o link para criar a senha. Cada pessoa precisa de um e-mail próprio.</p>
              <Formulario acao={adicionarUsuarioConta} className="grade" botao={<button type="submit">Adicionar e mandar o link</button>}>
                <input type="hidden" name="conta_id" value={c.id} />
                <label>Nome<input name="nome" required placeholder="Nome da pessoa" /></label>
                <label>E-mail de acesso<input name="email" type="email" required /></label>
                <label>Papel
                  <select name="papel" defaultValue="escritorio_operador">
                    <option value="escritorio_operador">Operador: emite, importa e baixa notas de todas as empresas</option>
                    <option value="escritorio_admin">Administrador: tudo do operador, mais criar usuários de empresa e o cadastro do contador</option>
                  </select>
                </label>
              </Formulario>
            </details>
            <Formulario acao={alterarModulos} className="grade" botao={<button type="submit" className="secundario">Salvar módulos</button>}>
              <input type="hidden" name="conta_id" value={c.id} />
              {MODULOS.map((m) => {
                const x = modulo(c.id, m.id);
                return (
                  <fieldset key={m.id} className="modulo-conta">
                    <label><input type="checkbox" name={`m_${m.id}`} defaultChecked={Boolean(x?.liberado)} /> {m.nome}</label>
                    <label>Liberado até (opcional)<input name={`ate_${m.id}`} type="date" defaultValue={x?.ate ?? ""} /></label>
                  </fieldset>
                );
              })}
            </Formulario>
            {!propria && (
              <Formulario acao={alterarSituacao} className="grade" botao={<button type="submit" className="secundario">Salvar situação</button>}>
                <input type="hidden" name="conta_id" value={c.id} />
                <label>Situação
                  <select name="situacao" defaultValue={c.situacao}>
                    <option value="teste">Cortesia (emite até a data de fim)</option>
                    <option value="ativa">Ativa</option>
                    <option value="suspensa">Suspensa (não emite)</option>
                    <option value="encerrada">Encerrada (não entra)</option>
                  </select>
                </label>
                <label>Fim da cortesia<input name="cortesia_ate" type="date" defaultValue={c.cortesia_ate ?? ""} /></label>
                <label>Motivo (opcional)<input name="motivo" maxLength={300} /></label>
              </Formulario>
            )}
          </section>
        );
      })}
    </>
  );
}
