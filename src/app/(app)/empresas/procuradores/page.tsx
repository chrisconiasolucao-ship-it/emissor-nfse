import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { diasParaVencer } from "@/lib/crypto/pfx";
import { documento } from "@/lib/formato";
import { supabaseServidor } from "@/lib/supabase/server";
import { desativarCertificadoProcurador, enviarCertificadoProcurador } from "../actions";

/**
 * Certificados de procurador (0027): o escritório guarda aqui o certificado dele (e-CNPJ ou e-CPF) uma vez
 * e escolhe, em cada empresa, emitir com ele. A empresa precisa ter dado procuração eletrônica no Portal da Receita.
 */
export default async function Procuradores() {
  const perfil = await perfilAtual();
  if (!eEscritorio(perfil)) redirect("/painel");
  const db = await supabaseServidor();
  const [{ data: certs }, { data: empresas }] = await Promise.all([
    db.from("certificado_conta").select("id, apelido, titular, cnpj_titular, cpf_titular, valido_ate, enviado_em").eq("ativo", true).eq("finalidade", "procurador").order("titular"),
    db.from("empresa").select("id, razao_social, certificado_conta_id").eq("certificado_uso", "procurador").eq("ativa", true).order("razao_social"),
  ]);
  return (
    <>
      <div className="cab">
        <div>
          <h1>Certificados de procurador</h1>
          <p>Um certificado do escritório (ou de outra pessoa) para emitir por várias empresas</p>
        </div>
        <div className="acoes"><Link className="botao secundario" href="/empresas">Voltar para Empresas</Link></div>
      </div>

      <div className="cartao">
        <h2 style={{ marginTop: 0 }}>Como funciona</h2>
        <ol className="suave" style={{ margin: 0, paddingLeft: 20 }}>
          <li>A empresa dá a procuração eletrônica para o escritório no Portal de Serviços da Receita (Controle de Acesso › Nova autorização), marcando o serviço da NFS-e.</li>
          <li>O escritório confirma a procuração recebida no mesmo portal.</li>
          <li>Aqui, envie uma vez o certificado A1 do escritório. Depois, na página de cada empresa, escolha emitir com ele.</li>
        </ol>
        <p className="suave" style={{ marginBottom: 0 }}>A nota continua saindo no nome e no CNPJ da empresa. Só muda quem assina. Sem procuração válida, a Receita recusa o envio e a nota fica rejeitada, sem gerar NFS-e.</p>
      </div>

      <h2>Certificados guardados</h2>
      <div className="cartao">
        {(certs ?? []).length === 0 && <p className="suave" style={{ margin: 0 }}>Nenhum certificado de procurador ainda.</p>}
        <div className="lista">
          {(certs ?? []).map((k) => {
            const dias = diasParaVencer(new Date(k.valido_ate));
            const usam = (empresas ?? []).filter((e) => e.certificado_conta_id === k.id);
            return (
              <div key={k.id}>
                <div>
                  <strong>{k.apelido ? `${k.apelido} · ` : ""}{k.titular}</strong>
                  <div className={dias <= 30 ? "msg alerta" : "suave"}>
                    {k.cnpj_titular ? `CNPJ ${documento(k.cnpj_titular)}` : `CPF ${documento(k.cpf_titular)}`} · válido até {new Date(k.valido_ate).toLocaleDateString("pt-BR")} ({dias} dias)
                  </div>
                  <div className="suave">{usam.length ? `Emitem com ele: ${usam.map((e) => e.razao_social).join(", ")}` : "Nenhuma empresa usando ainda."}</div>
                </div>
                <Formulario acao={desativarCertificadoProcurador} botao={<button type="submit" className="mini secundario">Retirar</button>}>
                  <input type="hidden" name="id" value={k.id} />
                </Formulario>
              </div>
            );
          })}
        </div>
      </div>

      <h2>Enviar certificado de procurador</h2>
      <div className="cartao">
        <Formulario acao={enviarCertificadoProcurador} className="grade" botao={<button type="submit">Guardar certificado</button>}>
          <label className="largo">Nome para reconhecer (opcional)<input name="apelido" placeholder="ex.: Escritório CHRISCON" maxLength={80} /></label>
          <label>Arquivo .pfx (A1)<input name="arquivo" type="file" accept=".pfx,.p12" required /></label>
          <label>Senha<input name="senha" type="password" autoComplete="off" required /></label>
        </Formulario>
      </div>
    </>
  );
}
