import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { eDono } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { documento } from "@/lib/formato";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { alterarSituacao, criarConta, novoLink } from "./actions";

export const dynamic = "force-dynamic";

const SITUACAO: Record<string, { rotulo: string; selo: string }> = {
  teste: { rotulo: "Cortesia", selo: "na_fila" },
  ativa: { rotulo: "Ativa", selo: "autorizada" },
  suspensa: { rotulo: "Suspensa", selo: "rejeitada" },
  encerrada: { rotulo: "Encerrada", selo: "cancelada" },
};
const data = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR") : "sem data de fim");
const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

type Conta = { id: string; nome: string; tipo: string; documento: string | null; email: string | null; situacao: string; cortesia_ate: string | null; criado_em: string };
type Usuario = { usuario_id: string; conta_id: string; nome: string | null; email: string | null; papel: string; ativo: boolean };

/** Dono do produto: quem tem acesso ao emissor, em que situação, e convite para o grupo fechado. */
export default async function Contas() {
  const perfil = await perfilAtual();
  if (!eDono(perfil)) redirect("/painel");
  const admin = supabaseAdmin();
  const [{ data: contas }, { data: empresas }, { data: usuarios }] = await Promise.all([
    admin.from("conta").select("id, nome, tipo, documento, email, situacao, cortesia_ate, criado_em").order("criado_em"),
    admin.from("empresa").select("conta_id, ativa"),
    admin.from("perfil_usuario").select("usuario_id, conta_id, nome, email, papel, ativo").order("nome"),
  ]);
  const lista = (contas ?? []) as Conta[];
  const qtdEmpresas = (id: string) => (empresas ?? []).filter((e) => e.conta_id === id && e.ativa).length;
  const doConta = (id: string) => ((usuarios ?? []) as Usuario[]).filter((u) => u.conta_id === id);
  const vencida = (c: Conta) => c.situacao === "teste" && c.cortesia_ate !== null && c.cortesia_ate < hoje();
  return (
    <>
      <div className="cab">
        <div>
          <h1>Contas e acessos</h1>
          <p>Cada conta é um escritório ou um empresário, e só enxerga as próprias empresas. Conta em cortesia emite até a data de fim. Suspensa entra, vê e baixa as notas, mas não emite. Encerrada não entra.</p>
        </div>
      </div>

      <section className="cartao">
        <h2>Liberar acesso para uma conta nova</h2>
        <p className="suave">A pessoa recebe um link para criar a própria senha. Copie o link que aparece depois de criar e mande por WhatsApp ou e-mail. O link vale uma vez só; se vencer, gere outro na lista abaixo.</p>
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
          <label>Dias de cortesia<input name="dias" type="number" min={0} max={365} defaultValue={60} /></label>
        </Formulario>
      </section>

      {lista.map((c) => {
        const s = SITUACAO[c.situacao] ?? { rotulo: c.situacao, selo: "" };
        const pessoas = doConta(c.id);
        const propria = c.id === perfil.contaId;
        return (
          <section className="cartao" key={c.id}>
            <div className="cab" style={{ marginBottom: 8 }}>
              <div>
                <h2 style={{ margin: 0 }}>{c.nome}{propria ? " (sua conta)" : ""}</h2>
                <span className="suave">
                  {c.tipo === "empresario" ? "Empresário" : "Escritório"}{c.documento ? ` · ${documento(c.documento)}` : ""} · {qtdEmpresas(c.id)} {qtdEmpresas(c.id) === 1 ? "empresa ativa" : "empresas ativas"} · desde {new Date(c.criado_em).toLocaleDateString("pt-BR")}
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
                      <td>{u.nome ?? "—"}<span className="suave">{u.email}{u.ativo ? "" : " · inativo"}</span></td>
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
