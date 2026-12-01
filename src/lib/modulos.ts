/**
 * Módulos do produto (0029). Cada conta recebe os que o dono liberar; dentro da conta, RAD e DAS são
 * ligados empresa por empresa. O banco repete estas regras (app.tenho_modulo, app.modulo_liberado).
 * Sem "server-only": o menu lateral (componente do navegador) usa a lista e moduloDoCaminho.
 */
export type Modulo = "emissor" | "rad" | "das";

export type InfoModulo = { id: Modulo; nome: string; resumo: string; inicio: string };

export const MODULOS: readonly InfoModulo[] = [
  { id: "emissor", nome: "TEU EMISSOR NFSE", resumo: "Emitir, cancelar e baixar as notas de serviço, e buscar as notas recebidas no ADN.", inicio: "/painel" },
  { id: "rad", nome: "TEU RAD", resumo: "CBS da Receita: créditos e débitos de cada empresa, conferência com as notas e DARF.", inicio: "/rad" },
  { id: "das", nome: "TEU DAS", resumo: "Apuração do Simples Nacional a partir das notas emitidas, com memória de cálculo.", inicio: "/das" },
];

/**
 * Itens do menu de cada módulo novo (o emissor monta o dele no layout, com a empresa aberta).
 * O RAD e o DAS acrescentam aqui as telas deles.
 */
export const MENU_MODULO: Record<Exclude<Modulo, "emissor">, { href: string; rotulo: string }[]> = {
  rad: [{ href: "/rad", rotulo: "Painel do RAD" }],
  das: [{ href: "/das", rotulo: "Apuração do mês" }],
};

/** Último módulo usado (só para o menu; não libera nada). */
export const COOKIE_MODULO = "teu-modulo";

export const infoModulo = (m: Modulo): InfoModulo => MODULOS.find((x) => x.id === m)!;

/** Telas que são só de um módulo. O resto (empresas, contas, avisos, municípios, início) é de todos. */
const DO_EMISSOR = ["/painel", "/notas", "/tomadores", "/servicos", "/cadastros", "/importar", "/baixar", "/relatorios"];

export function moduloDoCaminho(caminho: string): Modulo | null {
  const em = (base: string) => caminho === base || caminho.startsWith(`${base}/`);
  if (em("/rad") || em("/api/rad")) return "rad";
  if (em("/das") || em("/api/das")) return "das";
  if (DO_EMISSOR.some(em)) return "emissor";
  return null;
}

type LinhaContaModulo = { modulo: string; liberado: boolean; ate: string | null };

/** Módulos que valem hoje (hoje = AAAA-MM-DD em Brasília), na ordem da lista acima. */
export function modulosValendo(linhas: readonly LinhaContaModulo[], hoje: string): Modulo[] {
  const ok = new Set(linhas.filter((l) => l.liberado && (l.ate === null || l.ate >= hoje)).map((l) => l.modulo));
  return MODULOS.map((m) => m.id).filter((id) => ok.has(id));
}

/** Módulo da tela aberta, para o menu: tela de todos fica no último módulo usado, ou no primeiro liberado. */
export function moduloDoMenu(caminho: string, modulos: readonly Modulo[], ultimo: Modulo | null): Modulo | null {
  const doCaminho = moduloDoCaminho(caminho);
  if (doCaminho && modulos.includes(doCaminho)) return doCaminho;
  if (ultimo && modulos.includes(ultimo)) return ultimo;
  return modulos[0] ?? null;
}

/** Para onde vai quem acabou de entrar: um módulo só, direto nele; dois ou mais, a tela de escolha. */
export function destinoAoEntrar(modulos: readonly Modulo[]): string {
  if (modulos.length === 1) return infoModulo(modulos[0]!).inicio;
  return "/inicio";
}
