import { rotuloRegime } from "@/lib/empresa/regime";
import Link from "next/link";
import { Marca } from "@/components/marca";
import { ItensMenu, type GrupoMenu } from "@/components/menu-lateral";
import { TrocarEmpresa } from "@/components/trocar-empresa";
import { JanelaNovidades } from "@/components/novidades";
import { novidadesDoPerfil } from "@/lib/novidades/lista";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import { contaEmite, eDono, eEscritorio, temModulo } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { empresaAtual } from "@/lib/empresa-atual";
import { documento } from "@/lib/formato";
import { cookies } from "next/headers";
import { linkSuporte } from "@/lib/suporte";
import { avisoDaMensalidade } from "@/lib/cobranca/aviso";
import { AvisoMensalidade } from "@/components/aviso-mensalidade";
import { AvisoTeste } from "@/components/aviso-teste";
import { JanelaOferta } from "@/components/oferta-emissao";
import { COOKIE_OFERTA } from "@/lib/teste-emissao";
import { testeDaConta } from "@/lib/teste-emissao-dados";
import { COOKIE_MODULO, MENU_MODULO, MODULOS, type Modulo } from "@/lib/modulos";

export const dynamic = "force-dynamic";

const PAPEL: Record<string, string> = { escritorio_admin: "escritório · admin", escritorio_operador: "escritório", cliente_admin: "cliente · admin", cliente_usuario: "cliente" };

function iniciais(t: string): string {
  return t.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const perfil = await perfilAtual();
  const escritorio = eEscritorio(perfil);
  const producao = process.env.NFSE_AMBIENTE === "producao";
  const empresa = await empresaAtual(perfil);
  const teste = escritorio ? await testeDaConta(perfil.contaId) : ({ tipo: "nenhuma" } as const);
  // quem está testando ou já paga pelo escritório tem o plano e as faturas no menu
  const temPlano = escritorio && (teste.tipo === "testando" || ((await supabaseAdmin().from("cobranca").select("id", { count: "exact", head: true }).eq("conta_id", perfil.contaId).eq("tipo", "escritorio").eq("situacao", "ativa")).count ?? 0) > 0);
  const daEmpresa = [
    { href: "/painel", rotulo: "Painel" },
    { href: "/notas", rotulo: "Notas" },
    { href: "/notas/nova", rotulo: "Nova nota" },
    { href: "/agendadas", rotulo: "Agendar notas" },
    { href: "/tomadores", rotulo: "Tomadores (clientes)" },
    { href: "/servicos", rotulo: "Serviços" },
    { href: "/importar", rotulo: "Importar" },
    { href: "/baixar", rotulo: "Baixar em lote" },
    { href: "/relatorios", rotulo: "Relatórios" },
  ];
  // Escritório sem empresa aberta: painel inicial e as telas do escritório. Com empresa aberta: só as telas dela,
  // a troca rápida no topo e a volta ao painel inicial (que fecha a empresa).
  const grupos: GrupoMenu[] = !escritorio
    ? [{ itens: [...daEmpresa, ...(perfil.papel === "cliente_admin" && perfil.empresaId ? [{ href: `/empresas/${perfil.empresaId}`, rotulo: "Minha empresa" }] : [])] }]
    : empresa
      ? [
          { titulo: "Empresa aberta", itens: [...daEmpresa, { href: `/empresas/${empresa.id}`, rotulo: "Cadastro da empresa" }] },
          { titulo: "Escritório", itens: [{ href: "/api/empresa-atual", rotulo: "Painel inicial", simples: true }] },
        ]
      : [
          { titulo: "Escritório", itens: [
            { href: "/empresas", rotulo: "Painel inicial" },
            { href: "/empresas/gerenciar", rotulo: "Gerenciar empresas" },
            { href: "/relatorios", rotulo: "Relatórios" },
            { href: "/relatorios/assinados", rotulo: "Pedidos de assinatura" },
            { href: "/agendadas/acompanhar", rotulo: "Agendar notas" },
            { href: "/contador", rotulo: "Cadastro do contador" },
            { href: "/avisos", rotulo: "Avisos" },
            { href: "/municipios", rotulo: "Municípios" },
            ...(temPlano ? [{ href: "/planos", rotulo: "Plano e faturas" }] : []),
          ] },
          ...(eDono(perfil) ? [{ titulo: "Produto", itens: [{ href: "/contas", rotulo: "Contas e acessos" }, { href: "/cobranca", rotulo: "Cobrança" }] }] : []),
        ];
  // Módulos (0029): com mais de um, o menu mostra a troca no topo e os itens do módulo em uso.
  const modulos = MODULOS.filter((m) => (perfil.modulos ?? ["emissor"]).includes(m.id)).map(({ id, nome, inicio }) => ({ id, nome, inicio }));
  const comuns: GrupoMenu[] = escritorio
    ? [
        { titulo: "Escritório", itens: [
          { href: "/empresas/gerenciar", rotulo: "Gerenciar empresas" },
          { href: "/contador", rotulo: "Cadastro do contador" },
          { href: "/avisos", rotulo: "Avisos" },
        ] },
        ...(eDono(perfil) ? [{ titulo: "Produto", itens: [{ href: "/contas", rotulo: "Contas e acessos" }, { href: "/cobranca", rotulo: "Cobrança" }] }] : []),
      ]
    : [];
  // TEU BUSCA ADN (0034): só buscar no ADN e baixar em lote, com a trilha de primeiros passos.
  const soBusca = !temModulo(perfil, "emissor") && temModulo(perfil, "busca");
  const daBusca = [{ href: "/importar", rotulo: "Buscar no ADN" }, { href: "/baixar", rotulo: "Baixar em lote" }, { href: "/relatorios", rotulo: "Relatórios" }];
  const gruposBusca: GrupoMenu[] = !escritorio
    ? [{ itens: [{ href: "/comecar", rotulo: "Primeiros passos" }, ...daBusca] }]
    : empresa
      ? [
          { titulo: "Empresa aberta", itens: [...daBusca, { href: `/empresas/${empresa.id}`, rotulo: "Cadastro da empresa" }] },
          { titulo: "Escritório", itens: [{ href: "/api/empresa-atual?para=/comecar", rotulo: "Primeiros passos", simples: true }] },
        ]
      : [
          { titulo: "TEU BUSCA ADN", itens: [{ href: "/comecar", rotulo: "Primeiros passos" }, { href: "/relatorios", rotulo: "Relatórios" }, { href: "/planos", rotulo: "Emitir notas: planos" }] },
          ...comuns,
        ];
  const porModulo: Partial<Record<Modulo, GrupoMenu[]>> = {
    emissor: grupos,
    busca: gruposBusca,
    rad: [{ titulo: "TEU RAD", itens: MENU_MODULO.rad }, ...comuns],
    das: [{ titulo: "TEU DAS", itens: MENU_MODULO.das }, ...comuns],
  };
  const lista = escritorio && empresa
    ? ((await (await supabaseServidor()).from("empresa").select("id, razao_social, cnpj, regime").eq("ativa", true).order("razao_social")).data ?? [])
    : [];
  const nome = perfil.nome ?? perfil.email ?? "";
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const fimCortesia = perfil.conta?.situacao === "teste" && perfil.conta.cortesiaAte ? perfil.conta.cortesiaAte : null;
  const diasCortesia = fimCortesia ? Math.round((Date.parse(`${fimCortesia}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 86_400_000) : null;
  const avisoConta = !soBusca && !contaEmite(perfil, hoje)
    ? "O seu acesso está sem emissão: você pode ver e baixar as notas, mas não emitir novas. Fale com o suporte do emissor."
    : diasCortesia !== null && diasCortesia <= 10
      ? `O seu período de cortesia termina em ${new Date(`${fimCortesia}T12:00:00`).toLocaleDateString("pt-BR")}.`
      : null;
  const mensalidade = await avisoDaMensalidade(perfil, empresa?.id ?? null, hoje);
  // novidades que este usuário ainda não viu (aparece uma vez; Acessar ou Entendi marcam como vistas)
  const novidades = novidadesDoPerfil(perfil, perfil.criadoEm).filter((n) => !perfil.novidadesVistas.includes(n.id));
  // teste grátis da emissão (0049): oferta para o escritório que só busca no ADN; uma janela por vez, novidades primeiro
  const oferecer = teste.tipo === "oferta" && contaEmite(perfil, hoje) && novidades.length === 0 && !(await cookies()).has(COOKIE_OFERTA);
  return (
    <>
      {oferecer && <JanelaOferta />}
      {novidades.length > 0 && <JanelaNovidades novidades={novidades} />}
      {/* Faixa só no ambiente de teste; na produção real ela some (pedido do José, 30/11/2026). */}
      {!producao && <div className="faixa restrita">PRODUÇÃO RESTRITA · teste, sem valor fiscal</div>}
      <div className={`casca${producao ? " sem-faixa" : ""}`}>
        <aside className="menu">
          <Link href={modulos.length > 1 ? "/inicio" : soBusca ? "/comecar" : escritorio ? "/empresas" : "/painel"} className="marca">
            <Marca tamanho={36} escuro />
          </Link>
          {escritorio && (empresa ? (
            <div className="aberta">
              <span className="suave">Trabalhando em</span>
              <strong title={empresa.razao_social}>{empresa.razao_social}</strong>
              <span className="suave">{documento(empresa.cnpj)}{empresa.pausada ? " · pausada" : ""}</span>
              <TrocarEmpresa atual={empresa.id} para={soBusca ? "/importar" : "/painel"} empresas={lista.map((x) => ({ id: x.id, nome: x.razao_social, cnpj: x.cnpj, detalhe: `${documento(x.cnpj)} · ${rotuloRegime(x.regime)}` }))} />
            </div>
          ) : (
            <div className="aberta vazia"><span>Nenhuma empresa aberta.</span><span className="suave">{soBusca ? "Abra uma em Primeiros passos para buscar no ADN e baixar em lote." : "Abra uma no Painel inicial para ver painel, notas, tomadores e serviços dela."}</span></div>
          ))}
          <ItensMenu grupos={soBusca ? gruposBusca : grupos} modulos={modulos} porModulo={porModulo} ultimo={((await cookies()).get(COOKIE_MODULO)?.value as Modulo | undefined) ?? null} />
          <Link href="/ajuda" className="ajuda-link">Ajuda: manual e vídeo</Link>
          <a href={linkSuporte()} className="ajuda-link suporte-link" target="_blank" rel="noopener noreferrer">Suporte no WhatsApp</a>
          <div className="quem"><i aria-hidden="true">{iniciais(nome)}</i><span><b>{nome}</b>{PAPEL[perfil.papel] ?? perfil.papel}</span></div>
          <form action="/api/auth/sair" method="post" className="sair"><button type="submit" className="mini secundario">Sair</button></form>
        </aside>
        <main>{avisoConta && <div className="msg erro" role="status">{avisoConta} <a href={linkSuporte()} target="_blank" rel="noopener noreferrer">Falar com o suporte no WhatsApp</a></div>}{mensalidade && <AvisoMensalidade aviso={mensalidade} />}{teste.tipo === "testando" && <AvisoTeste ate={teste.ate} dias={teste.dias} />}{children}</main>
      </div>
    </>
  );
}
