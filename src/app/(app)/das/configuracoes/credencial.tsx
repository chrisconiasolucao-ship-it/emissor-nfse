import { Formulario } from "@/components/formulario";
import type { Perfil } from "@/lib/auth/permissoes";
import { documento } from "@/lib/formato";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { removerCredencialEmpresa, salvarCredencialEmpresa, salvarCredencialReceita } from "../api-actions";
import { cnpjQueDeclara, situacaoCredencial, situacaoPropria, type SituacaoCredencial } from "../pgdas";

const quando = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
const mascara = (s: string) => (s.length <= 8 ? "••••" : `${s.slice(0, 4)}••••${s.slice(-4)}`);
const vencida = (c: SituacaoCredencial) => Boolean(c.valido_ate && c.valido_ate < new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }));

function Selo({ credencial, vazio }: { credencial: SituacaoCredencial | null; vazio: React.ReactNode }) {
  if (!credencial) return vazio;
  if (vencida(credencial)) return <span className="selo na_fila">vencida</span>;
  return credencial.ultimo_teste_ok === false ? <span className="selo na_fila">teste não passou</span> : <span className="selo autorizada">cadastrada</span>;
}

function Resumo({ credencial }: { credencial: SituacaoCredencial }) {
  return (
    <p className="suave">
      {documento(credencial.documento_autor)} · Client ID {mascara(credencial.client_id)}
      {credencial.valido_ate && <> · válida até {new Date(`${credencial.valido_ate}T12:00:00`).toLocaleDateString("pt-BR")}</>}
      {credencial.ultimo_teste_em && <> · último teste em {quando(credencial.ultimo_teste_em)}: {credencial.ultimo_teste_ok ? "aceita pela Receita" : "não passou"}</>}
    </p>
  );
}

function CamposCredencial({ credencial }: { credencial: SituacaoCredencial | null }) {
  return (
    <>
      <label>Client ID<input name="client_id" autoComplete="off" defaultValue={credencial?.client_id ?? ""} required /></label>
      <label>Client Secret{credencial && <span className="suave"> (em branco mantém o atual)</span>}<input name="client_secret" type="password" autoComplete="new-password" required={!credencial} /></label>
      <label>Válida até (opcional)<input name="valido_ate" type="date" defaultValue={credencial?.valido_ate ?? ""} /></label>
    </>
  );
}

/** Credencial da Receita (Receita Integra) do escritório: uma só, para todas as empresas com procuração. */
export async function CredencialReceita({ perfil }: { perfil: Perfil }) {
  const { semSql, credencial } = await situacaoCredencial(supabaseAdmin(), perfil.contaId);
  return (
    <section className="cartao">
      <div className="cartao-cab">
        <h2 style={{ margin: 0 }}>Credencial do escritório</h2>
        <Selo credencial={credencial} vazio={<span className="selo na_fila">falta cadastrar</span>} />
      </div>
      <p><strong>Uma só para o escritório:</strong> vale para todas as empresas que deram procuração.</p>
      {semSql && <div className="msg alerta">Esta função ainda não está ligada neste banco (falta o SQL 0040_pgdas_api.sql).</div>}
      {credencial && <Resumo credencial={credencial} />}
      <p className="suave">Gere uma vez em <strong>consumo.tributos.gov.br</strong> (gov.br do CNPJ do escritório) › Gerar Credencial de Acesso para API › Nova Credencial › Gerar Token. Cada empresa precisa dar procuração eletrônica ao escritório no e-CAC.</p>
      {perfil.papel === "escritorio_admin" ? (
        <Formulario acao={salvarCredencialReceita} className="grade" botao={<button type="submit">Guardar credencial</button>}>
          <label>CNPJ do escritório (quem gerou)<input name="documento" inputMode="numeric" defaultValue={credencial?.documento_autor ?? ""} required /></label>
          <CamposCredencial credencial={credencial} />
        </Formulario>
      ) : <p className="suave">Só o administrador do escritório cadastra a credencial.</p>}
    </section>
  );
}

/** Credencial da própria empresa, para quem não deu procuração ao escritório. Matriz e filiais usam a mesma. */
export async function CredencialEmpresa({ perfil, empresa }: { perfil: Perfil; empresa: { id: string; cnpj: string } }) {
  const admin = supabaseAdmin();
  const alvo = { ...empresa, contaId: perfil.contaId };
  const [{ semSql, erro, credencial }, declara] = await Promise.all([situacaoPropria(admin, alvo), cnpjQueDeclara(admin, alvo)]);
  const outroAutor = credencial && credencial.documento_autor !== declara.cnpj;
  return (
    <section className="cartao">
      <div className="cartao-cab">
        <h2 style={{ margin: 0 }}>Credencial desta empresa</h2>
        <Selo credencial={credencial} vazio={<span className="selo">usa a do escritório</span>} />
      </div>
      <p><strong>Só para empresa sem procuração:</strong> {credencial ? "esta empresa fala com a Receita com a credencial dela." : "ela gera a própria credencial e você cadastra aqui."}</p>
      {semSql && <div className="msg alerta">Esta função ainda não está ligada neste banco (falta o SQL 0048_credencial_empresa.sql).</div>}
      {erro && <div className="msg erro">Não deu para ler a credencial desta empresa agora. Atualize a página.</div>}
      {credencial && <Resumo credencial={credencial} />}
      {outroAutor && <div className="msg alerta">Quem declara agora é o CNPJ {documento(declara.cnpj)} (matriz). Gere e cadastre a credencial desse CNPJ.</div>}
      {semSql || erro ? null : perfil.papel !== "escritorio_admin" ? <p className="suave">Só o administrador do escritório cadastra a credencial.</p> : (
        <>
          <details>
            <summary>{credencial ? "Trocar a credencial da empresa" : "Cadastrar a credencial da empresa"}</summary>
            <p className="suave">A empresa gera em <strong>consumo.tributos.gov.br</strong>, com o gov.br do CNPJ <strong>{documento(declara.cnpj)}</strong> › Gerar Credencial de Acesso para API › Nova Credencial › Gerar Token. Vale também para as filiais.</p>
            <Formulario acao={salvarCredencialEmpresa} className="grade" botao={<button type="submit">Guardar credencial da empresa</button>}>
              <input type="hidden" name="empresa_id" value={empresa.id} />
              <CamposCredencial credencial={credencial} />
            </Formulario>
          </details>
          {credencial && (
            <details>
              <summary>Remover a credencial da empresa</summary>
              <Formulario acao={removerCredencialEmpresa} botao={<button type="submit" className="secundario">Remover</button>}>
                <input type="hidden" name="empresa_id" value={empresa.id} />
                <label><input type="checkbox" name="confirmo" required /> Confirmo: a empresa volta a usar a credencial do escritório e precisa de procuração</label>
              </Formulario>
            </details>
          )}
        </>
      )}
    </section>
  );
}
