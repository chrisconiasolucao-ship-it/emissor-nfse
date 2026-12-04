import Link from "next/link";
import { redirect } from "next/navigation";
import { eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { documento } from "@/lib/formato";
import { reais } from "@/lib/money";
import { competenciaDe, textoAgenda } from "@/lib/recorrentes/agenda";
import { supabaseServidor } from "@/lib/supabase/server";
import { EscolherEmpresaAgendar } from "../escolher-empresa";

export const dynamic = "force-dynamic";

const ROTULO: Record<string, string> = { rascunho: "Rascunho", na_fila: "Na fila", enviando: "Enviando", autorizada: "Autorizada", rejeitada: "Rejeitada", cancelada: "Cancelada", substituida: "Substituída" };
const mes = (c: string | null) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : "—");
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
const abrir = (empresaId: string, para = "/agendadas") => `/api/empresa-atual?id=${empresaId}&para=${encodeURIComponent(para)}`;

type Empresa = { razao_social: string; cnpj: string } | null;

/**
 * Acompanhamento do contador (pedido do José, 04/12/2026): as notas agendadas de todas as empresas do escritório,
 * em três blocos: com problema, próximas emissões e emitidas no mês.
 */
export default async function AcompanharAgendadas({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const perfil = await perfilAtual();
  if (!eEscritorio(perfil)) redirect("/agendadas");
  const busca = await searchParams;
  const dias = [7, 15, 31].includes(Number(busca.dias)) ? Number(busca.dias) : 7;
  const agora = new Date();
  const ate = new Date(agora.getTime() + dias * 86_400_000).toISOString();
  const competencia = competenciaDe(agora);
  const db = await supabaseServidor(); // RLS: só as empresas da conta

  const [{ data: proximas, error }, { data: comErro }, { data: doMes }, { data: rejeitadas }] = await Promise.all([
    db.from("nota_recorrente").select("id, empresa_id, dia, hora, valor_servico, proxima_em, enviar_email, empresa:empresa_id(razao_social, cnpj), tomador:tomador(nome, documento)")
      .eq("ativa", true).not("proxima_em", "is", null).lte("proxima_em", ate).order("proxima_em").limit(500),
    db.from("nota_recorrente").select("id, empresa_id, valor_servico, ultimo_erro, ultimo_erro_em, empresa:empresa_id(razao_social, cnpj), tomador:tomador(nome)")
      .not("ultimo_erro", "is", null).order("ultimo_erro_em", { ascending: false }).limit(200),
    db.from("nota").select("id, empresa_id, situacao, valor_servico, numero_nfse, motivo_rejeicao, criado_em, empresa:empresa_id(razao_social, cnpj), tomador:tomador(nome), envios:envio_nota(canal, situacao, erro)")
      .not("recorrencia_id", "is", null).eq("competencia", competencia).order("criado_em", { ascending: false }).limit(1000),
    db.from("nota").select("id, empresa_id, competencia, valor_servico, motivo_rejeicao, empresa:empresa_id(razao_social, cnpj), tomador:tomador(nome)")
      .not("recorrencia_id", "is", null).eq("situacao", "rejeitada").order("criado_em", { ascending: false }).limit(200),
  ]);
  if (error) {
    return (
      <>
        <div className="cab"><div><h1>Agendar notas</h1></div></div>
        <p className="msg alerta">A tela de notas agendadas ainda não foi ligada no banco (falta rodar o SQL 0035). Detalhe: {error.message}</p>
      </>
    );
  }
  const emp = (e: unknown) => e as Empresa;
  const nome = (t: unknown) => (t as { nome: string; documento?: string } | null);
  const notasMes = (doMes ?? []).map((n) => ({ ...n, envios: (n.envios as unknown as { canal: string; situacao: string; erro: string | null }[] | null) ?? [] }));
  const emailsFalhos = notasMes.filter((n) => n.envios.some((e) => e.canal === "email" && e.situacao === "falhou") && !n.envios.some((e) => e.canal === "email" && e.situacao === "enviado"));
  const problemas = [
    ...(comErro ?? []).map((r) => ({ chave: `r${r.id}`, empresaId: r.empresa_id, empresa: emp(r.empresa), tomador: nome(r.tomador)?.nome ?? "—", valor: r.valor_servico, oque: "Nota não foi criada", detalhe: r.ultimo_erro, quando: r.ultimo_erro_em, link: abrir(r.empresa_id) })),
    ...(rejeitadas ?? []).map((n) => ({ chave: `n${n.id}`, empresaId: n.empresa_id, empresa: emp(n.empresa), tomador: nome(n.tomador)?.nome ?? "—", valor: n.valor_servico, oque: `Rejeitada (${mes(n.competencia)})`, detalhe: n.motivo_rejeicao, quando: null as string | null, link: abrir(n.empresa_id, `/notas/${n.id}`) })),
    ...emailsFalhos.map((n) => ({ chave: `e${n.id}`, empresaId: n.empresa_id, empresa: emp(n.empresa), tomador: nome(n.tomador)?.nome ?? "—", valor: n.valor_servico, oque: "E-mail ao cliente falhou", detalhe: n.envios.find((e) => e.situacao === "falhou")?.erro ?? null, quando: null as string | null, link: abrir(n.empresa_id, `/notas/${n.id}`) })),
  ];
  const t = { autorizada: 0, fila: 0, rejeitada: 0 };
  for (const n of notasMes) {
    if (n.situacao === "autorizada") t.autorizada++;
    else if (n.situacao === "rejeitada") t.rejeitada++;
    else if (n.situacao === "na_fila" || n.situacao === "enviando") t.fila++;
  }

  return (
    <>
      <div className="cab">
        <div>
          <h1>Agendar notas</h1>
          <p>Todas as empresas do escritório. Para agendar, escolha a empresa logo abaixo.</p>
        </div>
      </div>

      <div className="indicadores">
        <div className={`indicador${problemas.length ? " erro" : ""}`}><span className="rot">Com problema</span><span className="val">{problemas.length}</span><span className="sub">{problemas.length ? "precisam de atenção" : "tudo certo"}</span></div>
        <div className="indicador"><span className="rot">Próximas {dias} dias</span><span className="val">{(proximas ?? []).length}</span><span className="sub">notas agendadas</span></div>
        <div className="indicador"><span className="rot">Autorizadas em {mes(competencia)}</span><span className="val">{t.autorizada}</span><span className="sub">de {notasMes.length} geradas</span></div>
        <div className="indicador fila"><span className="rot">Na fila agora</span><span className="val">{t.fila}</span><span className="sub">a Receita responde em minutos</span></div>
      </div>

      <EscolherEmpresaAgendar />

      <section className="cartao" aria-labelledby="t-prob" style={{ marginTop: 18 }}>
        <div className="cartao-cab"><h2 id="t-prob" style={{ margin: 0 }}>Com problema</h2><span className="suave">Corrija na empresa e emita de novo.</span></div>
        {problemas.length === 0 ? <p className="suave" style={{ margin: 0 }}>Nenhum problema nas notas agendadas.</p> : (
          <div className="tabela">
            <table>
              <thead><tr><th>Empresa</th><th>Cliente</th><th className="num">Valor</th><th>O que houve</th><th><span className="so-leitor">Abrir</span></th></tr></thead>
              <tbody>
                {problemas.map((p) => (
                  <tr key={p.chave} className="com-erro">
                    <td><strong>{p.empresa?.razao_social ?? "—"}</strong><span className="suave">{p.empresa?.cnpj ? documento(p.empresa.cnpj) : ""}</span></td>
                    <td>{p.tomador}</td>
                    <td className="num">{reais(p.valor)}</td>
                    <td><b>{p.oque}</b>{p.detalhe && <span className="suave" style={{ color: "var(--erro)", display: "block" }}>{p.detalhe}</span>}{p.quando && <span className="suave">{quando(p.quando)}</span>}</td>
                    <td className="num"><Link className="botao mini secundario" href={p.link} prefetch={false}>Abrir</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="cartao" aria-labelledby="t-prox" style={{ marginTop: 18 }}>
        <div className="cartao-cab">
          <h2 id="t-prox" style={{ margin: 0 }}>Próximas emissões</h2>
          <form method="get" className="acoes" style={{ alignItems: "center" }}>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>Mostrar
              <select name="dias" defaultValue={String(dias)}><option value="7">7 dias</option><option value="15">15 dias</option><option value="31">31 dias</option></select>
            </label>
            <button type="submit" className="mini secundario">Ver</button>
          </form>
        </div>
        {(proximas ?? []).length === 0 ? <p className="suave" style={{ margin: 0 }}>Nenhuma nota agendada para os próximos {dias} dias.</p> : (
          <div className="tabela">
            <table>
              <thead><tr><th>Quando</th><th>Empresa</th><th>Cliente</th><th className="num">Valor</th><th>Agenda</th><th><span className="so-leitor">Abrir</span></th></tr></thead>
              <tbody>
                {(proximas ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap"><b>{quando(r.proxima_em)}</b></td>
                    <td><strong>{emp(r.empresa)?.razao_social ?? "—"}</strong></td>
                    <td>{nome(r.tomador)?.nome ?? "—"}</td>
                    <td className="num">{reais(r.valor_servico)}</td>
                    <td className="nowrap suave">{textoAgenda(r.dia, r.hora)}{r.enviar_email ? " · e-mail" : ""}</td>
                    <td className="num"><Link className="botao mini secundario" href={abrir(r.empresa_id)} prefetch={false}>Abrir</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="cartao" aria-labelledby="t-mes" style={{ marginTop: 18 }}>
        <div className="cartao-cab"><h2 id="t-mes" style={{ margin: 0 }}>Geradas em {mes(competencia)}</h2><span className="suave">{t.autorizada} autorizadas · {t.fila} na fila · {t.rejeitada} rejeitadas</span></div>
        {notasMes.length === 0 ? <p className="suave" style={{ margin: 0 }}>Nenhuma nota agendada foi gerada neste mês ainda.</p> : (
          <div className="tabela">
            <table>
              <thead><tr><th>Empresa</th><th>Cliente</th><th className="num">Valor</th><th>Situação</th><th>E-mail</th><th>Criada em</th><th><span className="so-leitor">Abrir</span></th></tr></thead>
              <tbody>
                {notasMes.map((n) => {
                  const email = n.envios.filter((e) => e.canal === "email");
                  const ok = email.some((e) => e.situacao === "enviado");
                  return (
                    <tr key={n.id} className={n.situacao === "rejeitada" ? "com-erro" : undefined}>
                      <td><strong>{emp(n.empresa)?.razao_social ?? "—"}</strong></td>
                      <td>{nome(n.tomador)?.nome ?? "—"}{n.numero_nfse && <span className="suave">NFS-e nº {n.numero_nfse}</span>}</td>
                      <td className="num">{reais(n.valor_servico)}</td>
                      <td><span className={`selo ${n.situacao}`}>{ROTULO[n.situacao] ?? n.situacao}</span></td>
                      <td>{ok ? "Enviado" : email.length ? <span style={{ color: "var(--erro)" }}>Falhou</span> : <span className="suave">—</span>}</td>
                      <td className="nowrap">{quando(n.criado_em)}</td>
                      <td className="num"><Link className="botao mini secundario" href={abrir(n.empresa_id, `/notas/${n.id}`)} prefetch={false}>Abrir</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
