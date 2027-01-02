import Link from "next/link";
import { redirect } from "next/navigation";
import { contaEmite, eEscritorio, temModulo } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { documento } from "@/lib/formato";
import { trilhaBusca, type EmpresaTrilha } from "@/lib/trilha-busca";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import { CartaoOferta } from "@/components/oferta-emissao";
import { testeDaConta } from "@/lib/teste-emissao-dados";
import { linkSuporte } from "@/lib/suporte";

export const dynamic = "force-dynamic";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const abrir = (id: string, para: string) => `/api/empresa-atual?id=${id}&para=${encodeURIComponent(para)}`;

/**
 * Primeiros passos do TEU BUSCA ADN (pedido do José, 02/12/2026): quem só busca no ADN e baixa em lote
 * cai aqui ao entrar. A trilha mostra o que já foi feito e qual é o próximo passo, e embaixo ficam as
 * empresas com os atalhos para buscar e baixar.
 */
export default async function Comecar({ searchParams }: { searchParams: Promise<{ sem?: string }> }) {
  const perfil = await perfilAtual();
  // quem tem o emissor completo usa o painel de sempre
  if (temModulo(perfil, "emissor")) redirect(eEscritorio(perfil) ? "/empresas" : "/painel");
  const { sem } = await searchParams;
  const escritorio = eEscritorio(perfil);
  const db = await supabaseServidor();
  const teste = escritorio && contaEmite(perfil, new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })) ? await testeDaConta(perfil.contaId) : ({ tipo: "nenhuma" } as const);

  // RLS: só as empresas da conta (escritório) ou a do cliente
  const { data: lidas } = await db.from("empresa").select("id, razao_social, cnpj, certificado_uso, certificado_conta_id").eq("ativa", true).order("razao_social");
  const ids = (lidas ?? []).map((e) => String(e.id));
  const admin = supabaseAdmin();
  const [{ data: certs }, { data: cursores }, { data: lotes }] = ids.length
    ? await Promise.all([
        db.from("certificado").select("empresa_id, valido_ate").eq("ativo", true).in("empresa_id", ids),
        // adn_cursor e log_seguranca não são lidos pela tela; as empresas já vieram filtradas pelo RLS acima
        admin.from("adn_cursor").select("empresa_id, atualizado_em").in("empresa_id", ids),
        admin.from("log_seguranca").select("empresa_id, quando").eq("evento", "exportacao").like("alvo", "lote_nfse:%").in("empresa_id", ids).order("quando", { ascending: false }).limit(200),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  const empresas: EmpresaTrilha[] = (lidas ?? []).map((e) => {
    const cert = (certs ?? []).find((c) => c.empresa_id === e.id);
    return {
      id: String(e.id),
      nome: String(e.razao_social),
      cnpj: String(e.cnpj),
      certificado: Boolean(cert) || (e.certificado_uso === "procurador" && Boolean(e.certificado_conta_id)),
      certificadoAte: cert?.valido_ate ? String(cert.valido_ate) : null,
      ultimaBusca: ((cursores ?? []).find((c) => c.empresa_id === e.id)?.atualizado_em as string | undefined) ?? null,
      ultimoLote: ((lotes ?? []).find((l) => l.empresa_id === e.id)?.quando as string | undefined) ?? null,
    };
  });
  const t = trilhaBusca(empresas, escritorio);
  const semCert = empresas.find((e) => !e.certificado);
  const semBusca = empresas.find((e) => e.certificado && !e.ultimaBusca);
  const comBusca = empresas.find((e) => e.ultimaBusca);

  const botaoDoPasso: Record<string, React.ReactNode> = {
    empresa: <Link className="botao" href="/empresas/nova">Cadastrar empresa</Link>,
    certificado: semCert ? <Link className="botao" href={`/empresas/${semCert.id}`}>Enviar o certificado de {semCert.nome}</Link> : null,
    buscar: semBusca ? <a className="botao" href={abrir(semBusca.id, "/importar")}>Buscar as notas de {semBusca.nome}</a> : null,
    baixar: comBusca ? <a className="botao" href={abrir(comBusca.id, "/baixar")}>Baixar em lote de {comBusca.nome}</a> : null,
  };

  return (
    <>
      <div className="cab">
        <div>
          <h1>Primeiros passos</h1>
          <p>O seu acesso é para buscar no ADN da Receita as notas de serviço das suas empresas (prestadas e tomadas), conferir nos relatórios e baixar os XMLs em lote para o seu sistema. Emitir e cancelar notas não fazem parte dele.</p>
        </div>
      </div>
      {sem === "emissor" && <div className="msg alerta" role="status">Emitir, cancelar e cadastrar tomadores e serviços não fazem parte do seu acesso. {teste.tipo === "nenhuma" ? <>Para liberar, <a href={linkSuporte("Olá! Quero liberar a emissão de notas na minha conta.")} target="_blank" rel="noopener noreferrer">fale com o suporte no WhatsApp</a>.</> : <>Para liberar, <Link href="/planos">{teste.tipo === "oferta" ? "teste grátis por 7 dias" : "contrate um plano"}</Link>.</>}</div>}
      {(teste.tipo === "oferta" || teste.tipo === "terminou") && <CartaoOferta terminouEm={teste.tipo === "terminou" ? teste.ate : null} />}

      <section className="cartao trilha" aria-labelledby="t-trilha">
        <div className="trilha-cab">
          <h2 id="t-trilha">{t.pronto ? "Tudo pronto" : `Passo ${t.atual + 1} de ${t.passos.length}`}</h2>
          <span className="suave">{t.feitos} de {t.passos.length} feitos</span>
        </div>
        <div className="trilha-barra" aria-hidden="true"><i style={{ width: `${(t.feitos / t.passos.length) * 100}%` }} /></div>
        <ol className="trilha-passos">
          {t.passos.map((p, i) => (
            <li key={p.id} className={p.feito ? "feito" : i === t.atual ? "agora" : "depois"}>
              <span className="trilha-num" aria-hidden="true">{p.feito ? "✓" : i + 1}</span>
              <div>
                <strong>{p.titulo}</strong>
                <span className="so-leitor">{p.feito ? " (feito)" : i === t.atual ? " (próximo passo)" : ""}</span>
                <p>{p.texto}</p>
                {!p.feito && i === t.atual && botaoDoPasso[p.id] && <div className="acoes">{botaoDoPasso[p.id]}</div>}
              </div>
            </li>
          ))}
        </ol>
        {t.pronto && <p className="msg ok">Pronto. Todo dia de manhã o sistema busca sozinho as notas novas das suas empresas no ADN. No fim do mês, confira as notas em <Link href="/relatorios">Relatórios</Link> e baixe o lote da competência.</p>}
      </section>

      <section className="cartao lista-cadastro" aria-labelledby="t-empresas">
        <div className="cartao-cab busca-linha" style={{ margin: 0 }}>
          <h3 id="t-empresas" style={{ margin: 0 }}>Suas empresas</h3>
          {escritorio && <Link className="botao mini secundario dir" href="/empresas/nova">+ Cadastrar empresa</Link>}
        </div>
        {empresas.length === 0 ? <p className="suave" style={{ padding: 16, margin: 0 }}>Nenhuma empresa cadastrada ainda.</p> : (
          <div className="tabela sem-borda">
            <table>
              <thead><tr><th>Empresa</th><th>Certificado</th><th>Última busca no ADN</th><th><span className="so-leitor">Ações</span></th></tr></thead>
              <tbody>
                {empresas.map((e) => (
                  <tr key={e.id}>
                    <td><strong>{e.nome}</strong><span className="suave">CNPJ {documento(e.cnpj)}</span></td>
                    <td>{e.certificado
                      ? <span className="selo autorizada">{e.certificadoAte ? `válido até ${new Date(e.certificadoAte).toLocaleDateString("pt-BR")}` : "procurador"}</span>
                      : escritorio ? <Link href={`/empresas/${e.id}`}>Enviar certificado</Link> : <span className="selo na_fila">falta o certificado</span>}</td>
                    <td className="nowrap">{e.ultimaBusca ? quando(e.ultimaBusca) : <span className="suave">ainda não buscou</span>}</td>
                    <td className="num nowrap">
                      <a className="botao mini secundario" href={escritorio ? abrir(e.id, "/importar") : "/importar"}>Buscar no ADN</a>{" "}
                      <a className="botao mini secundario" href={escritorio ? abrir(e.id, "/baixar") : "/baixar"}>Baixar em lote</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
