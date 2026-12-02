import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { eDono } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { documento } from "@/lib/formato";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MODULOS } from "@/lib/modulos";
import { telefoneWhatsApp } from "@/lib/envio/mensagens";
import { criarConta, decidirPedido, novoLink, salvarConta } from "./actions";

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
                  {c.tipo === "empresario" ? "Empresário" : "Escritório"}{modulo(c.id, "busca")?.liberado && !modulo(c.id, "emissor")?.liberado ? " · só busca no ADN e lote" : ""}{c.documento ? ` · ${documento(c.documento)}` : ""} · {qtdEmpresas(c.id)} {qtdEmpresas(c.id) === 1 ? "empresa ativa" : "empresas ativas"} · desde {new Date(c.criado_em).toLocaleDateString("pt-BR")}{foneNoCabecalho && <> · <Fone numero={c.telefone} /></>}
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
                      <td>{u.papel.startsWith("escritorio") ? "administra a conta" : "usuário de empresa"}</td>
                      <td className="num">
                        <Formulario acao={novoLink} className="em-linha" botao={<button type="submit" className="mini secundario">Gerar link de senha</button>}>
                          <input type="hidden" name="usuario_id" value={u.usuario_id} />
                        </Formulario>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Um formulário só para módulos e situação: com dois botões, marcar os módulos e clicar em
                "Salvar situação" perdia as caixas (pedido do José, 02/12/2026). */}
            <Formulario acao={salvarConta} className="grade" botao={<button type="submit">{propria ? "Salvar módulos" : "Salvar módulos e situação"}</button>}>
              <input type="hidden" name="conta_id" value={c.id} />
              <strong className="largo" style={{ margin: 0 }}>Módulos liberados</strong>
              {propria && <p className="suave largo" style={{ margin: 0 }}>A sua própria conta fica sempre com o Emissor. Para testar o acesso só de busca, crie uma conta de teste acima com outro e-mail e Acesso “Só buscar no ADN e baixar em lote”.</p>}
              {MODULOS.map((m) => {
                const x = modulo(c.id, m.id);
                // na própria conta o Emissor não sai (a ação recusa): fica marcado e travado
                const travado = propria && m.id === "emissor";
                return (
                  <fieldset key={m.id} className="modulo-conta">
                    {travado && <input type="hidden" name="m_emissor" value="on" />}
                    <label><input type="checkbox" name={travado ? undefined : `m_${m.id}`} defaultChecked={travado || Boolean(x?.liberado)} disabled={travado} /> {m.nome}</label>
                    <label>Liberado até (opcional)<input name={`ate_${m.id}`} type="date" defaultValue={x?.ate ?? ""} /></label>
                  </fieldset>
                );
              })}
              {!propria && (
                <>
                  <strong className="largo" style={{ margin: "8px 0 0" }}>Situação da conta</strong>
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
                </>
              )}
            </Formulario>
          </section>
        );
      })}
    </>
  );
}
