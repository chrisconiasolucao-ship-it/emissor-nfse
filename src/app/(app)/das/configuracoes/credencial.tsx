import { Formulario } from "@/components/formulario";
import type { Perfil } from "@/lib/auth/permissoes";
import { documento } from "@/lib/formato";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { salvarCredencialReceita } from "../api-actions";
import { situacaoCredencial } from "../pgdas";

const quando = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
const mascara = (s: string) => (s.length <= 8 ? "••••" : `${s.slice(0, 4)}••••${s.slice(-4)}`);

/** Credencial da Receita (Receita Integra): uma por escritório, vale para todas as empresas. */
export async function CredencialReceita({ perfil }: { perfil: Perfil }) {
  const { semSql, credencial } = await situacaoCredencial(supabaseAdmin(), perfil.contaId);
  return (
    <section className="cartao">
      <div className="cartao-cab">
        <h2 style={{ margin: 0 }}>Credencial da Receita</h2>
        {credencial ? <span className={credencial.ultimo_teste_ok === false ? "selo na_fila" : "selo autorizada"}>{credencial.ultimo_teste_ok === false ? "teste não passou" : "cadastrada"}</span> : <span className="selo na_fila">falta cadastrar</span>}
      </div>
      <p><strong>Uma só para o escritório:</strong> vale para todas as empresas.</p>
      {semSql && <div className="msg alerta">Esta função ainda não está ligada neste banco (falta o SQL 0040_pgdas_api.sql).</div>}
      {credencial && (
        <p className="suave">
          {documento(credencial.documento_autor)} · Client ID {mascara(credencial.client_id)}
          {credencial.valido_ate && <> · válida até {new Date(`${credencial.valido_ate}T12:00:00`).toLocaleDateString("pt-BR")}</>}
          {credencial.ultimo_teste_em && <> · último teste em {quando(credencial.ultimo_teste_em)}: {credencial.ultimo_teste_ok ? "aceita pela Receita" : "não passou"}</>}
        </p>
      )}
      <p className="suave">Gere uma vez em <strong>consumo.tributos.gov.br</strong> (gov.br do CNPJ do escritório) › Gerar Credencial de Acesso para API › Nova Credencial › Gerar Token. Cada empresa precisa dar procuração eletrônica ao escritório no e-CAC.</p>
      {perfil.papel === "escritorio_admin" ? (
        <Formulario acao={salvarCredencialReceita} className="grade" botao={<button type="submit">Guardar credencial</button>}>
          <label>CNPJ do escritório (quem gerou)<input name="documento" inputMode="numeric" defaultValue={credencial?.documento_autor ?? ""} required /></label>
          <label>Client ID<input name="client_id" autoComplete="off" defaultValue={credencial?.client_id ?? ""} required /></label>
          <label>Client Secret{credencial && <span className="suave"> (em branco mantém o atual)</span>}<input name="client_secret" type="password" autoComplete="new-password" required={!credencial} /></label>
          <label>Válida até (opcional)<input name="valido_ate" type="date" defaultValue={credencial?.valido_ate ?? ""} /></label>
        </Formulario>
      ) : <p className="suave">Só o administrador do escritório cadastra a credencial.</p>}
    </section>
  );
}
