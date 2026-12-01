"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { moduloDoMenu, type Modulo } from "@/lib/modulos";

/** `simples`: link comum (sem prefetch), para rotas que gravam cookie, como a que fecha a empresa aberta. */
export type ItemMenu = { href: string; rotulo: string; simples?: boolean };
export type GrupoMenu = { titulo?: string; itens: ItemMenu[] };

/**
 * Itens do menu lateral em grupos; marca o item da tela atual (a Nova nota não acende "Notas").
 * Com mais de um módulo liberado, mostra no topo a troca de módulo e só os grupos do módulo em uso.
 * Telas de todos (empresas, avisos, contas) ficam no último módulo usado (cookie gravado pelo proxy).
 */
export function ItensMenu({ grupos, modulos = [], porModulo = {}, ultimo = null }: {
  grupos: GrupoMenu[];
  modulos?: { id: Modulo; nome: string; inicio: string }[];
  porModulo?: Partial<Record<Modulo, GrupoMenu[]>>;
  ultimo?: Modulo | null;
}) {
  const atual = usePathname();
  const ids = modulos.map((m) => m.id);
  const emUso = moduloDoMenu(atual, ids, ultimo);
  const visiveis = (emUso && porModulo[emUso]) ?? grupos;
  const ativo = visiveis.flatMap((g) => g.itens)
    .filter((i) => atual === i.href || atual.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="Menu principal">
      {modulos.length > 1 && (
        <div className="menu-grupo menu-modulos">
          <span className="menu-titulo">Módulo</span>
          {modulos.map((m) => <Link key={m.id} href={m.inicio} aria-current={m.id === emUso ? "page" : undefined}>{m.nome}</Link>)}
        </div>
      )}
      {visiveis.map((g, k) => (
        <div key={k} className="menu-grupo">
          {g.titulo && <span className="menu-titulo">{g.titulo}</span>}
          {g.itens.map((i) => i.simples
            ? <a key={i.href} href={i.href}>{i.rotulo}</a>
            : <Link key={i.href} href={i.href} aria-current={i.href === ativo ? "page" : undefined}>{i.rotulo}</Link>)}
        </div>
      ))}
    </nav>
  );
}
