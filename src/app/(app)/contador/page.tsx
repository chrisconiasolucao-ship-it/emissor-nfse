import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { diasParaVencer } from "@/lib/crypto/pfx";
import { documento } from "@/lib/formato";
import { supabaseServidor } from "@/lib/supabase/server";
import { salvarContador } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Cadastro do contador (0033): feito uma vez no escritório e vale para todas as empresas da conta.
 * Serve para assinar o faturamento; o certificado de emitir nota continua no cadastro de cada empresa.
 */
export default async function Contador() {
  const perfil = await perfilAtual();
  if (!eEscritorio(perfil)) redirect("/painel");
  const admin = perfil.papel === "escritorio_admin";
  const db = await supabaseServidor();
  const [conf, certs] = await Promise.all([
    db.from("assinatura_contador").select("certificado_conta_id, nome, crc, atualizado_em").maybeSingle(),
    db.from("certificado_conta").select("id, apelido, titular, cnpj_titular, cpf_titular, valido_ate, finalidade").eq("ativo", true).order("titular"),
  ]);
  const semSql = Boolean(conf.error || certs.error);
  const contador = conf.data;
  const lista = certs.data ?? [];
  const atual = contador ? lista.find((c) => c.id === contador.certificado_conta_id) ?? null : null;
  const doc = (k: { cnpj_titular: string | null; cpf_titular: string | null }) => (k.cpf_titular ? `CPF ${documento(k.cpf_titular)}` : `CNPJ ${documento(k.cnpj_titular)}`);
  // procuradores podem ser reaproveitados (mesmo e-CPF do contador), sem enviar o arquivo de novo
  const procuradores = lista.filter((c) => c.finalidade === "procurador");

  return (
    <>
      <div className="cab">
        <div>
          <h1>Cadastro do contador</h1>
          <p>Feito uma vez no escritório, vale para todas as empresas · usado para assinar o faturamento</p>
        </div>
        <div className="acoes"><Link className="botao secundario" href="/relatorios/assinados">Pedidos de faturamento assinado</Link></div>
      </div>

      {semSql && <div className="msg alerta">Esta função ainda não está ligada neste banco (falta o SQL 0033).</div>}

      <div className="cartao">
        <h2 style={{ marginTop: 0 }}>Contador que assina</h2>
        {contador ? (
          <>
            <p style={{ margin: 0 }}><strong>{contador.nome}</strong> · CRC {contador.crc}</p>
            {atual ? (
              <p className={diasParaVencer(new Date(atual.valido_ate)) <= 30 ? "msg alerta" : "suave"} style={{ margin: "4px 0 0" }}>
                Certificado de {atual.titular} ({doc(atual)}) · válido até {new Date(atual.valido_ate).toLocaleDateString("pt-BR")} ({diasParaVencer(new Date(atual.valido_ate))} dias)
              </p>
            ) : <p className="msg erro" style={{ margin: "4px 0 0" }}>O certificado do contador foi retirado ou venceu. Envie o novo abaixo.</p>}
          </>
        ) : (
          <p className="msg alerta" style={{ margin: 0 }}>Ainda sem contador cadastrado: nenhum faturamento pode sair assinado até salvar abaixo.</p>
        )}
        <p className="suave" style={{ marginBottom: 0 }}>
          A nota fiscal continua sendo emitida com o certificado escolhido no cadastro de cada empresa. Este cadastro só define quem assina o faturamento como contador.
        </p>
      </div>

      <h2>{contador ? "Alterar o cadastro" : "Cadastrar o contador"}</h2>
      <div className="cartao">
        {admin ? (
          <Formulario acao={salvarContador} className="grade" botao={<button type="submit">Salvar contador</button>}>
            <label>Nome do contador<input name="nome" defaultValue={contador?.nome ?? perfil.nome ?? ""} maxLength={120} required /></label>
            <label>CRC<input name="crc" defaultValue={contador?.crc ?? ""} placeholder="ex.: RS-094958/O" maxLength={30} required /></label>
            <label>Certificado A1 do contador (.pfx){contador ? " — só se for trocar" : ""}<input name="arquivo" type="file" accept=".pfx,.p12" /></label>
            <label>Senha do certificado<input name="senha" type="password" autoComplete="off" /></label>
            {procuradores.length > 0 && (
              <label className="largo">Ou usar um certificado que já está guardado como procurador
                <select name="certificado" defaultValue="">
                  <option value="">{contador ? "Manter o certificado atual" : "Não, vou enviar o arquivo"}</option>
                  {procuradores.map((c) => <option key={c.id} value={c.id}>{c.apelido ? `${c.apelido} · ` : ""}{c.titular} · {doc(c)}</option>)}
                </select>
              </label>
            )}
            <p className="suave largo" style={{ margin: 0 }}>Use de preferência o e-CPF do contador. O arquivo e a senha ficam guardados cifrados, como os demais certificados, e não aparecem na lista de procuradores.</p>
          </Formulario>
        ) : <p className="suave" style={{ margin: 0 }}>Só o administrador do escritório altera o cadastro do contador.</p>}
      </div>
    </>
  );
}
