import Link from "next/link";
import { ItensMenu, type GrupoMenu } from "@/components/menu-lateral";
import { TrocarEmpresa } from "@/components/trocar-empresa";
import { supabaseServidor } from "@/lib/supabase/server";
import { contaEmite, eDono, eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { empresaAtual } from "@/lib/empresa-atual";
import { documento } from "@/lib/formato";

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
  const daEmpresa = [
    { href: "/painel", rotulo: "Painel" },
    { href: "/notas", rotulo: "Notas" },
    { href: "/notas/nova", rotulo: "Nova nota" },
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
            { href: "/avisos", rotulo: "Avisos" },
            { href: "/municipios", rotulo: "Municípios" },
          ] },
          ...(eDono(perfil) ? [{ titulo: "Produto", itens: [{ href: "/contas", rotulo: "Contas e acessos" }] }] : []),
        ];
  const lista = escritorio && empresa
    ? ((await (await supabaseServidor()).from("empresa").select("id, razao_social, cnpj, regime").eq("ativa", true).order("razao_social")).data ?? [])
    : [];
  const nome = perfil.nome ?? perfil.email ?? "";
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const fimCortesia = perfil.conta?.situacao === "teste" && perfil.conta.cortesiaAte ? perfil.conta.cortesiaAte : null;
  const diasCortesia = fimCortesia ? Math.round((Date.parse(`${fimCortesia}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 86_400_000) : null;
  const avisoConta = !contaEmite(perfil, hoje)
    ? "O seu acesso está sem emissão: você pode ver e baixar as notas, mas não emitir novas. Fale com o suporte do emissor."
    : diasCortesia !== null && diasCortesia <= 10
      ? `O seu período de cortesia termina em ${new Date(`${fimCortesia}T12:00:00`).toLocaleDateString("pt-BR")}.`
      : null;
  return (
    <>
      <div className={`faixa ${producao ? "producao" : "restrita"}`}>
        {producao ? "PRODUÇÃO · notas com valor fiscal" : "PRODUÇÃO RESTRITA · teste, sem valor fiscal"}
      </div>
      <div className="casca">
        <aside className="menu">
          <Link href={escritorio ? "/empresas" : "/painel"} className="marca">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-chriscon.svg" alt="" width={38} height={38} />
            <span><strong>CHRISCON · NFS-e</strong><small>emissor de notas</small></span>
          </Link>
          {escritorio && (empresa ? (
            <div className="aberta">
              <span className="suave">Trabalhando em</span>
              <strong title={empresa.razao_social}>{empresa.razao_social}</strong>
              <span className="suave">{documento(empresa.cnpj)}{empresa.pausada ? " · pausada" : ""}</span>
              <TrocarEmpresa atual={empresa.id} empresas={lista.map((x) => ({ id: x.id, nome: x.razao_social, cnpj: x.cnpj, detalhe: `${documento(x.cnpj)} · ${x.regime}` }))} />
            </div>
          ) : (
            <div className="aberta vazia"><span>Nenhuma empresa aberta.</span><span className="suave">Abra uma no Painel inicial para ver painel, notas, tomadores e serviços dela.</span></div>
          ))}
          <ItensMenu grupos={grupos} />
          <div className="quem"><i aria-hidden="true">{iniciais(nome)}</i><span><b>{nome}</b>{PAPEL[perfil.papel] ?? perfil.papel}</span></div>
          <form action="/api/auth/sair" method="post" className="sair"><button type="submit" className="mini secundario">Sair</button></form>
        </aside>
        <main>{avisoConta && <div className="msg erro" role="status">{avisoConta}</div>}{children}</main>
      </div>
    </>
  );
}
