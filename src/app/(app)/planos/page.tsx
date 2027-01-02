import { redirect } from "next/navigation";
import { CartaoOferta } from "@/components/oferta-emissao";
import { contaEmite, eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { empresasQueContam } from "@/lib/cobranca/contagem";
import { JUROS_MES, MULTA_ATRASO, rotuloFatura, TOLERANCIA_DIAS, type Faixa, type Fatura } from "@/lib/cobranca/regras";
import { documento } from "@/lib/formato";
import { reais } from "@/lib/money";
import { linkSuporte } from "@/lib/suporte";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vencimentoDaAssinatura } from "@/lib/teste-emissao";
import { hojeSP, testeDaConta } from "@/lib/teste-emissao-dados";
import { Contratar } from "./contratar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const data = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");
type Plano = { situacao: string; valor: string | number; limite_empresas: number | null; valor_extra: string | number | null; primeiro_vencimento: string; cobranca_fatura: Fatura[] };

/** Planos da emissão (02/01/2027): teste grátis, contratação pelo próprio escritório e, depois, o plano dele. */
export default async function Planos() {
  const perfil = await perfilAtual();
  if (!eEscritorio(perfil)) redirect("/inicio");
  const db = supabaseAdmin();
  const hoje = hojeSP();
  const [teste, c, k, fx] = await Promise.all([
    testeDaConta(perfil.contaId),
    db.from("conta").select("nome, tipo, documento, email, telefone").eq("id", perfil.contaId).maybeSingle(),
    db.from("cobranca").select("situacao, valor, limite_empresas, valor_extra, primeiro_vencimento, cobranca_fatura(asaas_id, situacao, valor, vencimento, pago_em, link)").eq("conta_id", perfil.contaId).eq("tipo", "escritorio").eq("situacao", "ativa").maybeSingle(),
    db.from("cobranca_faixa").select("ate_empresas, valor, valor_extra").order("ate_empresas"),
  ]);
  const plano = k.data as unknown as Plano | null;
  const faixas = (fx.data ?? []) as Faixa[];
  const conta = c.data;
  const admin = perfil.papel === "escritorio_admin";

  if (plano) {
    const faturas = plano.cobranca_fatura.filter((f) => f.situacao !== "DELETED").sort((a, b) => b.vencimento.localeCompare(a.vencimento)).slice(0, 12);
    return (
      <>
        <div className="cab"><div><h1>Seu plano</h1><p>A emissão de notas está liberada para as empresas do escritório.</p></div></div>
        <section className="cartao">
          <h2>{reais(plano.valor)} por mês{plano.limite_empresas ? `, até ${plano.limite_empresas} empresas` : ""}</h2>
          <p>1º vencimento em {data(plano.primeiro_vencimento)}. O pagamento é por Pix, boleto ou cartão, na página do Asaas.</p>
          {admin && (faturas.length === 0 ? <p className="suave">A 1ª fatura está sendo gerada. Atualize esta página em alguns minutos; ela também chega por e-mail.</p> : (
            <div className="tabela sem-borda">
              <table>
                <thead><tr><th>Vencimento</th><th>Valor</th><th>Situação</th><th>Fatura</th></tr></thead>
                <tbody>{faturas.map((f) => <tr key={f.asaas_id}><td>{data(f.vencimento)}</td><td>{reais(f.valor)}</td><td>{rotuloFatura(f.situacao)}</td><td>{f.link ? <a href={f.link} target="_blank" rel="noopener noreferrer">{f.pago_em ? "Abrir" : "Pagar agora"}</a> : "—"}</td></tr>)}</tbody>
              </table>
            </div>
          ))}
          <p className="suave">Para mudar de plano ou cancelar, <a href={linkSuporte("Olá! Quero mudar ou cancelar o meu plano do Teu Emissor.")} target="_blank" rel="noopener noreferrer">fale com o suporte no WhatsApp</a>.</p>
        </section>
      </>
    );
  }
  if (teste.tipo === "nenhuma" || !conta || !contaEmite(perfil, hoje)) {
    return (
      <>
        <div className="cab"><div><h1>Planos</h1></div></div>
        <section className="cartao"><p>Para falar de planos da sua conta, <a href={linkSuporte("Olá! Quero saber dos planos do Teu Emissor.")} target="_blank" rel="noopener noreferrer">chame o suporte no WhatsApp</a>.</p></section>
      </>
    );
  }
  const contam = (await empresasQueContam(db, perfil.contaId).catch(() => [])).length;
  const { count: ativas } = await db.from("empresa").select("id", { count: "exact", head: true }).eq("conta_id", perfil.contaId).eq("ativa", true);
  return (
    <>
      <div className="cab"><div><h1>Planos para emitir notas</h1><p>O valor depende de quantas empresas do escritório emitem nota. Buscar no ADN e baixar em lote já fazem parte.</p></div></div>
      {(teste.tipo === "oferta" || teste.tipo === "terminou") && <CartaoOferta terminouEm={teste.tipo === "terminou" ? teste.ate : null} naTelaDePlanos />}
      {conta.tipo !== "escritorio" || faixas.length === 0 ? (
        <section className="cartao"><p>Para contratar, <a href={linkSuporte("Olá! Quero contratar a emissão de notas.")} target="_blank" rel="noopener noreferrer">chame o suporte no WhatsApp</a>.</p></section>
      ) : !admin ? (
        <section className="cartao"><p>Quem contrata o plano é o administrador do escritório. Peça para ele entrar e abrir esta tela.</p></section>
      ) : (
        <Contratar
          faixas={faixas.map((f) => ({ ate_empresas: f.ate_empresas, valor: String(f.valor), valor_extra: f.valor_extra ? String(f.valor_extra) : null }))}
          sugestao={Math.max(1, contam, ativas ?? 0)}
          minimo={contam}
          vencimento={data(vencimentoDaAssinatura(teste, hoje))}
          dados={{ nome: conta.nome, documento: conta.documento ? documento(conta.documento) : "", email: conta.email ?? perfil.email ?? "", telefone: conta.telefone ?? "" }}
          regras={`Depois do vencimento há multa de ${MULTA_ATRASO}% e juros de ${JUROS_MES}% ao mês, e a emissão para após ${TOLERANCIA_DIAS} dias de atraso.`}
        />
      )}
    </>
  );
}
