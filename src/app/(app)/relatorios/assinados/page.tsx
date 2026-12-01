import Link from "next/link";
import { Formulario } from "@/components/formulario";
import { eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { diasParaVencer } from "@/lib/crypto/pfx";
import { documento } from "@/lib/formato";
import { reais } from "@/lib/money";
import { supabaseServidor } from "@/lib/supabase/server";
import { aprovarPedido, recusarPedido, salvarContador } from "./actions";

export const dynamic = "force-dynamic";

type Pedido = {
  id: string; empresa_id: string; ano: number; situacao: string; pedido_por_nome: string | null; pedido_em: string;
  decidido_por_nome: string | null; decidido_em: string | null; automatico: boolean; motivo: string | null; erro: string | null;
  total: string | null; assinaturas: { papel: string; nome: string; documento: string }[] | null;
};

const quando = (s: string | null) => (s ? new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "");
const SELO: Record<string, [string, string]> = {
  pendente: ["alerta", "Aguardando o contador"], assinado: ["autorizada", "Assinado"], recusado: ["rejeitada", "Recusado"], erro: ["rejeitada", "Erro"],
};

/**
 * Faturamento assinado: o cliente acompanha os pedidos e baixa o PDF; o escritório aprova ou recusa,
 * escolhe o certificado do contador e vê quais empresas estão liberadas automaticamente.
 */
export default async function Assinados() {
  const perfil = await perfilAtual();
  const escritorio = eEscritorio(perfil);
  const db = await supabaseServidor();
  const pedidosQ = await db.from("pedido_assinatura")
    .select("id, empresa_id, ano, situacao, pedido_por_nome, pedido_em, decidido_por_nome, decidido_em, automatico, motivo, erro, total, assinaturas")
    .order("pedido_em", { ascending: false }).limit(200);
  const semSql = Boolean(pedidosQ.error);
  const pedidos = (pedidosQ.data ?? []) as Pedido[];
  const { data: empresas } = await db.from("empresa").select("id, razao_social, cnpj, faturamento_assinado_auto").order("razao_social");
  const nomeEmpresa = (id: string) => (empresas ?? []).find((e) => e.id === id)?.razao_social ?? "—";
  const pendentes = pedidos.filter((p) => p.situacao === "pendente");
  const outros = pedidos.filter((p) => p.situacao !== "pendente");

  const [{ data: contador }, { data: certs }] = escritorio
    ? await Promise.all([
        db.from("assinatura_contador").select("certificado_conta_id, nome, crc").maybeSingle(),
        db.from("certificado_conta").select("id, apelido, titular, cnpj_titular, cpf_titular, valido_ate").eq("ativo", true).order("titular"),
      ])
    : [{ data: null }, { data: [] }];
  const certContador = contador ? (certs ?? []).find((c) => c.id === contador.certificado_conta_id) ?? null : null;
  const liberadas = (empresas ?? []).filter((e) => e.faturamento_assinado_auto);

  const linhaPedido = (p: Pedido, acoes: boolean) => (
    <div key={p.id}>
      <div>
        <strong>{nomeEmpresa(p.empresa_id)} · faturamento {p.ano}</strong>{" "}
        <span className={`selo ${SELO[p.situacao]?.[0] ?? ""}`}>{SELO[p.situacao]?.[1] ?? p.situacao}</span>
        <div className="suave">
          Pedido por {p.pedido_por_nome ?? "—"} em {quando(p.pedido_em)}
          {p.decidido_em && ` · ${p.situacao === "recusado" ? "recusado" : "assinado"} ${p.automatico ? "automaticamente" : `por ${p.decidido_por_nome ?? "—"}`} em ${quando(p.decidido_em)}`}
          {p.total && p.situacao === "assinado" && ` · total ${reais(p.total)}`}
        </div>
        {p.assinaturas && p.situacao === "assinado" && <div className="suave">Assinaturas: {p.assinaturas.map((a) => `${a.nome} (${a.documento})`).join(" e ")}</div>}
        {p.situacao === "recusado" && p.motivo && <div className="msg alerta">Motivo: {p.motivo}</div>}
        {p.erro && p.situacao === "pendente" && <div className="msg erro">Última tentativa: {p.erro}</div>}
      </div>
      <div className="acoes">
        {p.situacao === "assinado" && <a className="botao mini" href={`/api/relatorios/assinados/${p.id}`}>Baixar PDF assinado</a>}
        {acoes && (
          <>
            <Formulario acao={aprovarPedido} className="em-linha" botao={<button type="submit" className="mini">Aprovar e assinar</button>}>
              <input type="hidden" name="id" value={p.id} />
            </Formulario>
            <Formulario acao={recusarPedido} className="em-linha" botao={<button type="submit" className="mini secundario">Recusar</button>}>
              <input type="hidden" name="id" value={p.id} />
              <input name="motivo" placeholder="Motivo (o cliente vê)" maxLength={300} required />
            </Formulario>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="cab">
        <div>
          <p style={{ margin: 0 }}><Link href="/relatorios">Relatórios</Link></p>
          <h1>Faturamento assinado</h1>
          <p>{escritorio ? "Pedidos dos clientes, assinatura do contador e empresas liberadas" : "Seus pedidos de faturamento com assinatura digital"}</p>
        </div>
        <div className="acoes"><Link className="botao secundario" href="/relatorios/faturamento">Abrir Faturamento mensal</Link></div>
      </div>

      {semSql && <div className="msg alerta">Esta função ainda não está ligada neste banco (falta o SQL 0033).</div>}

      {escritorio && (
        <>
          <h2>Aguardando aprovação</h2>
          <div className="cartao">
            {pendentes.length === 0 ? <p className="suave" style={{ margin: 0 }}>Nenhum pedido esperando.</p> : <div className="lista">{pendentes.map((p) => linhaPedido(p, true))}</div>}
          </div>
        </>
      )}

      <h2>{escritorio ? "Já decididos" : "Pedidos"}</h2>
      <div className="cartao">
        {(escritorio ? outros : pedidos).length === 0
          ? <p className="suave" style={{ margin: 0 }}>{escritorio ? "Nenhum pedido decidido ainda." : "Você ainda não pediu nenhum faturamento assinado. Abra Relatórios › Faturamento mensal e use Pedir faturamento assinado."}</p>
          : <div className="lista">{(escritorio ? outros : pedidos).map((p) => linhaPedido(p, false))}</div>}
      </div>

      {escritorio && (
        <>
          <h2>Assinatura do contador</h2>
          <div className="cartao">
            {contador ? (
              <p style={{ marginTop: 0 }}>
                Assina hoje: <strong>{contador.nome}</strong> · CRC {contador.crc}
                {certContador && <span className={diasParaVencer(new Date(certContador.valido_ate)) <= 30 ? "msg alerta" : "suave"} style={{ display: "block" }}>
                  Certificado {certContador.titular} ({certContador.cpf_titular ? `CPF ${documento(certContador.cpf_titular)}` : `CNPJ ${documento(certContador.cnpj_titular)}`}) · válido até {new Date(certContador.valido_ate).toLocaleDateString("pt-BR")}
                </span>}
                {!certContador && <span className="msg erro" style={{ display: "block" }}>O certificado escolhido foi retirado. Escolha outro abaixo.</span>}
              </p>
            ) : (
              <p className="msg alerta" style={{ marginTop: 0 }}>Ainda sem contador escolhido: nenhum faturamento pode ser assinado até salvar abaixo.</p>
            )}
            {perfil.papel === "escritorio_admin" ? (
              (certs ?? []).length === 0 ? (
                <p className="suave" style={{ marginBottom: 0 }}>Envie antes o certificado A1 do contador (de preferência o e-CPF) em <Link href="/empresas/procuradores">Certificados de procurador</Link>. Ele fica guardado cifrado, como os outros.</p>
              ) : (
                <Formulario acao={salvarContador} className="grade" botao={<button type="submit">Salvar contador</button>}>
                  <label className="largo">Certificado que assina
                    <select name="certificado" defaultValue={contador?.certificado_conta_id ?? ""} required>
                      <option value="" disabled>Escolha</option>
                      {(certs ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.apelido ? `${c.apelido} · ` : ""}{c.titular} · {c.cpf_titular ? `CPF ${documento(c.cpf_titular)}` : `CNPJ ${documento(c.cnpj_titular)}`}</option>
                      ))}
                    </select>
                  </label>
                  <label>Nome do contador<input name="nome" defaultValue={contador?.nome ?? perfil.nome ?? ""} maxLength={120} required /></label>
                  <label>CRC<input name="crc" defaultValue={contador?.crc ?? ""} placeholder="ex.: RS-094958/O" maxLength={30} required /></label>
                </Formulario>
              )
            ) : <p className="suave" style={{ marginBottom: 0 }}>Só o administrador do escritório troca o contador.</p>}
          </div>

          <h2>Empresas liberadas automaticamente</h2>
          <div className="cartao">
            {liberadas.length === 0
              ? <p className="suave" style={{ margin: 0 }}>Nenhuma. Para liberar, abra o cadastro da empresa e ligue Faturamento assinado › Liberar automaticamente.</p>
              : <div className="lista">{liberadas.map((e) => (
                  <div key={e.id}><div><strong>{e.razao_social}</strong><div className="suave">CNPJ {documento(e.cnpj)}</div></div><Link className="botao mini secundario" href={`/empresas/${e.id}`}>Abrir cadastro</Link></div>
                ))}</div>}
          </div>
        </>
      )}
    </>
  );
}
