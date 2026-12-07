import Link from "next/link";
import { redirect } from "next/navigation";
import { eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { documento } from "@/lib/formato";
import { reais } from "@/lib/money";
import { competenciaDe, somarMeses, textoAgenda } from "@/lib/recorrentes/agenda";
import { type Cor, situacaoAgendamento, type UltimaNota } from "@/lib/recorrentes/situacao";
import { supabaseServidor } from "@/lib/supabase/server";
import { pausarOuRetomar } from "../actions";
import { EscolherEmpresaAgendar } from "../escolher-empresa";

export const dynamic = "force-dynamic";

const ROTULO: Record<string, string> = { rascunho: "Rascunho", na_fila: "Na fila", enviando: "Enviando", autorizada: "Autorizada", rejeitada: "Rejeitada", cancelada: "Cancelada", substituida: "Substituída" };
const mes = (c: string | null) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : "—");
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
const abrir = (empresaId: string, para = "/agendadas") => `/api/empresa-atual?id=${empresaId}&para=${encodeURIComponent(para)}`;

type Empresa = { razao_social: string; cnpj: string } | null;

const COLUNAS: { cor: Cor; titulo: string; vazio: string }[] = [
  { cor: "vermelho", titulo: "Com erro", vazio: "Nenhum erro." },
  { cor: "amarelo", titulo: "Atenção", vazio: "Nada pedindo atenção." },
  { cor: "verde", titulo: "Em dia", vazio: "Nenhum agendamento em dia." },
  { cor: "cinza", titulo: "Pausados", vazio: "Nenhum pausado." },
];
const POR_COLUNA = 6;

type Busca = { dias?: string; ver?: string; empresa?: string; col?: string };

/** Endereço desta tela mantendo os filtros (Lista/Kanban, empresa, coluna aberta). */
function aqui(b: { ver: string; empresa: string | null; col?: string | null; dias?: number }) {
  const q = new URLSearchParams();
  if (b.ver !== "kanban") q.set("ver", b.ver);
  if (b.empresa) q.set("empresa", b.empresa);
  if (b.col) q.set("col", b.col);
  if (b.dias && b.dias !== 7) q.set("dias", String(b.dias));
  const t = q.toString();
  return `/agendadas/acompanhar${t ? `?${t}` : ""}`;
}

/**
 * Acompanhamento do contador (pedido do José, 04/12/2026): os agendamentos de todas as empresas do escritório.
 * Duas formas de ver, com botão de troca: Kanban (colunas por situação: com erro, atenção, em dia, pausados) e
 * Lista (com problema, próximas emissões e geradas no mês). Filtro por empresa nas duas.
 */
export default async function AcompanharAgendadas({ searchParams }: { searchParams: Promise<Busca> }) {
  const perfil = await perfilAtual();
  if (!eEscritorio(perfil)) redirect("/agendadas");
  const busca = await searchParams;
  const ver = busca.ver === "lista" ? "lista" : "kanban";
  const empresaFiltro = busca.empresa && /^[0-9a-f-]{36}$/i.test(busca.empresa) ? busca.empresa : null;
  const dias = [7, 15, 31].includes(Number(busca.dias)) ? Number(busca.dias) : 7;
  const db = await supabaseServidor(); // RLS: só as empresas da conta
  const { data: empresas } = await db.from("empresa").select("id, razao_social").order("razao_social").limit(2000);

  const cabecalho = (
    <div className="cab">
      <div>
        <h1>Agendar notas</h1>
        <p>Todas as empresas do escritório · horário de Brasília.</p>
      </div>
      <div className="acoes" style={{ alignItems: "end" }}>
        <nav className="troca-visao" aria-label="Forma de ver">
          <Link href={aqui({ ver: "lista", empresa: empresaFiltro, dias })} className={ver === "lista" ? "ativo" : undefined} aria-current={ver === "lista" ? "page" : undefined}>Lista</Link>
          <Link href={aqui({ ver: "kanban", empresa: empresaFiltro })} className={ver === "kanban" ? "ativo" : undefined} aria-current={ver === "kanban" ? "page" : undefined}>Kanban</Link>
        </nav>
        <form method="get" className="acoes" style={{ alignItems: "end" }}>
          {ver === "lista" && <input type="hidden" name="ver" value="lista" />}
          {ver === "lista" && dias !== 7 && <input type="hidden" name="dias" value={dias} />}
          <label>Empresa
            <select name="empresa" defaultValue={empresaFiltro ?? ""}>
              <option value="">Todas as empresas</option>
              {(empresas ?? []).map((e) => <option key={e.id} value={e.id}>{e.razao_social}</option>)}
            </select>
          </label>
          <button type="submit" className="secundario">Filtrar</button>
        </form>
      </div>
    </div>
  );

  if (ver === "kanban") return <Kanban db={db} empresaFiltro={empresaFiltro} col={busca.col ?? null} cabecalho={cabecalho} />;

  const agora = new Date();
  const ate = new Date(agora.getTime() + dias * 86_400_000).toISOString();
  const competencia = competenciaDe(agora);
  // filtro por empresa; sem filtro, todas (o RLS já limita às empresas da conta)
  const [op, val] = empresaFiltro ? ["eq", empresaFiltro] : ["not.is", "null"];

  const [{ data: proximas, error }, { data: comErro }, { data: doMes }, { data: rejeitadas }] = await Promise.all([
    db.from("nota_recorrente").select("id, empresa_id, dia, hora, valor_servico, proxima_em, enviar_email, empresa:empresa_id(razao_social, cnpj), tomador:tomador(nome, documento)").filter("empresa_id", op, val)
      .eq("ativa", true).not("proxima_em", "is", null).lte("proxima_em", ate).order("proxima_em").limit(500),
    db.from("nota_recorrente").select("id, empresa_id, valor_servico, ultimo_erro, ultimo_erro_em, empresa:empresa_id(razao_social, cnpj), tomador:tomador(nome)").filter("empresa_id", op, val)
      .not("ultimo_erro", "is", null).order("ultimo_erro_em", { ascending: false }).limit(200),
    db.from("nota").select("id, empresa_id, situacao, valor_servico, numero_nfse, motivo_rejeicao, criado_em, empresa:empresa_id(razao_social, cnpj), tomador:tomador(nome), envios:envio_nota(canal, situacao, erro)").filter("empresa_id", op, val)
      .not("recorrencia_id", "is", null).eq("competencia", competencia).order("criado_em", { ascending: false }).limit(1000),
    db.from("nota").select("id, empresa_id, competencia, valor_servico, motivo_rejeicao, empresa:empresa_id(razao_social, cnpj), tomador:tomador(nome)").filter("empresa_id", op, val)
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
      {cabecalho}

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
            <input type="hidden" name="ver" value="lista" />
            {empresaFiltro && <input type="hidden" name="empresa" value={empresaFiltro} />}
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

type Db = Awaited<ReturnType<typeof supabaseServidor>>;
type Cartao = {
  id: string; empresa_id: string; dia: number; hora: string; valor_servico: string; ativa: boolean; proxima_em: string | null;
  ultimo_erro: string | null; enviar_email: boolean; atualizado_em: string;
  empresa: { razao_social: string } | null; tomador: { nome: string; email: string | null } | null;
};

/** Kanban (aprovado pelo José, 04/12/2026): um cartão por agendamento, nas colunas da situação. */
async function Kanban({ db, empresaFiltro, col, cabecalho }: { db: Db; empresaFiltro: string | null; col: string | null; cabecalho: React.ReactNode }) {
  const desde = somarMeses(competenciaDe(new Date()), -3);
  let qRecs = db.from("nota_recorrente")
    .select("id, empresa_id, dia, hora, valor_servico, ativa, proxima_em, ultimo_erro, enviar_email, atualizado_em, empresa:empresa_id(razao_social), tomador:tomador(nome, email)")
    .order("proxima_em", { nullsFirst: false }).limit(3000);
  let qNotas = db.from("nota").select("recorrencia_id, situacao, competencia, motivo_rejeicao")
    .not("recorrencia_id", "is", null).gte("competencia", desde)
    .order("competencia", { ascending: false }).order("criado_em", { ascending: false }).limit(5000);
  if (empresaFiltro) {
    qRecs = qRecs.eq("empresa_id", empresaFiltro);
    qNotas = qNotas.eq("empresa_id", empresaFiltro);
  }
  // boletos ligados (0038): selo "boleto" no cartão da competência da próxima nota; sem o SQL, sem selo
  let qBol = db.from("boleto").select("recorrencia_id, competencia").eq("situacao", "ligado").not("recorrencia_id", "is", null).gte("competencia", desde).limit(5000);
  if (empresaFiltro) qBol = qBol.eq("empresa_id", empresaFiltro);
  const [{ data: recs, error }, { data: notas }, { data: bols }] = await Promise.all([qRecs, qNotas, qBol]);
  const comBoleto = new Set((bols ?? []).map((b) => `${b.recorrencia_id}|${b.competencia}`));
  const compDe = (r: { proxima_em: string | null }) => (r.proxima_em ? competenciaDe(new Date(r.proxima_em)) : competenciaDe(new Date()));
  if (error) {
    return (
      <>
        {cabecalho}
        <p className="msg alerta">A tela de notas agendadas ainda não foi ligada no banco (falta rodar o SQL 0035). Detalhe: {error.message}</p>
      </>
    );
  }
  const ultima = new Map<string, UltimaNota>();
  for (const n of notas ?? []) if (!ultima.has(String(n.recorrencia_id))) ultima.set(String(n.recorrencia_id), n);
  const cartoes = ((recs ?? []) as unknown as Cartao[]).map((r) => ({ r, s: situacaoAgendamento(r, ultima.get(r.id)) }));
  const voltar = aqui({ ver: "kanban", empresa: empresaFiltro, col });

  return (
    <>
      {cabecalho}
      {cartoes.length === 0 ? (
        <p className="suave">Nenhum agendamento {empresaFiltro ? "nesta empresa" : "ainda"}. Para agendar, escolha a empresa logo abaixo.</p>
      ) : (
        <div className="kanban">
          {COLUNAS.map((c) => {
            const daqui = cartoes.filter((x) => x.s.cor === c.cor);
            const aberta = col === c.cor;
            const mostrar = aberta ? daqui : daqui.slice(0, POR_COLUNA);
            const resto = daqui.length - mostrar.length;
            return (
              <section key={c.cor} className="kanban-col" aria-labelledby={`k-${c.cor}`}>
                <div className="kanban-cab">
                  <span id={`k-${c.cor}`} className={`st ${c.cor}`}>{c.titulo}</span>
                  <span className="kanban-conta">{daqui.length}</span>
                </div>
                {daqui.length === 0 && <p className="suave kanban-vazio">{c.vazio}</p>}
                {mostrar.map(({ r, s }) => (
                  <article key={r.id} className={`kanban-cartao ${c.cor}`}>
                    <span className="kanban-empresa">{r.empresa?.razao_social ?? "—"}</span>
                    <strong className="kanban-cliente">{r.tomador?.nome ?? "—"}{comBoleto.has(`${r.id}|${compDe(r)}`) && <span className="selo-boleto" title={`Boleto de ${mes(compDe(r))} anexado`}>boleto</span>}</strong>
                    <div className="kanban-linha"><span className="suave">{textoAgenda(r.dia, r.hora)}</span><b>{reais(r.valor_servico)}</b></div>
                    {s.detalhe && <p className={`kanban-detalhe${c.cor === "vermelho" ? " erro" : ""}`}>{s.rotulo === "Pausado" ? `pausado desde ${quando(r.atualizado_em).slice(0, 10)}` : s.detalhe}</p>}
                    {!s.detalhe && s.rotulo === "Pausado" && <p className="kanban-detalhe">pausado desde {quando(r.atualizado_em).slice(0, 10)}</p>}
                    <div className="kanban-rodape">
                      {r.ativa ? (
                        <span className="suave">{r.proxima_em ? `próx. ${quando(r.proxima_em)}` : "encerrado"}</span>
                      ) : !s.encerrada ? (
                        <form action={pausarOuRetomar}>
                          <input type="hidden" name="empresa_id" value={r.empresa_id} />
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="voltar" value={voltar} />
                          <button type="submit" name="acao" value="retomar" className="mini secundario">Retomar</button>
                        </form>
                      ) : <span />}
                      <Link className={`botao mini${c.cor === "verde" || c.cor === "cinza" ? " secundario" : ""}`} href={abrir(r.empresa_id, `/agendadas?detalhes=${r.id}`)} prefetch={false}>Detalhes</Link>
                    </div>
                  </article>
                ))}
                {resto > 0 && <Link className="kanban-mais" href={aqui({ ver: "kanban", empresa: empresaFiltro, col: c.cor })} scroll={false}>+ {resto} {c.titulo.toLowerCase()} · ver todos</Link>}
                {aberta && daqui.length > POR_COLUNA && <Link className="kanban-mais" href={aqui({ ver: "kanban", empresa: empresaFiltro })} scroll={false}>mostrar menos</Link>}
              </section>
            );
          })}
        </div>
      )}
      <EscolherEmpresaAgendar />
    </>
  );
}
