/**
 * Módulos do produto (0029). Cada conta recebe os que o dono liberar; dentro da conta, RAD e DAS são
 * ligados empresa por empresa. O banco repete estas regras (app.tenho_modulo, app.modulo_liberado).
 * Sem "server-only": o menu lateral (componente do navegador) usa a lista e moduloDoCaminho.
 */
export type Modulo = "emissor" | "busca" | "rad" | "das";

export type InfoModulo = { id: Modulo; nome: string; resumo: string; inicio: string };

export const MODULOS: readonly InfoModulo[] = [
  { id: "emissor", nome: "TEU EMISSOR NFSE", resumo: "Emitir, cancelar e baixar as notas de serviço, e buscar as notas recebidas no ADN.", inicio: "/painel" },
  { id: "busca", nome: "TEU BUSCA ADN", resumo: "Buscar no ADN as notas prestadas e tomadas, conferir nos relatórios e baixar os XMLs em lote. Não emite nem cancela notas.", inicio: "/comecar" },
  { id: "rad", nome: "TEU RAD", resumo: "CBS da Receita: créditos e débitos de cada empresa, conferência com as notas e DARF.", inicio: "/rad" },
  { id: "das", nome: "TEU DAS", resumo: "Apuração do Simples Nacional a partir das notas emitidas, com memória de cálculo.", inicio: "/das" },
];

/**
 * Itens do menu de cada módulo novo (o emissor monta o dele no layout, com a empresa aberta).
 * O RAD e o DAS acrescentam aqui as telas deles.
 */
export const MENU_MODULO: Record<Exclude<Modulo, "emissor" | "busca">, { href: string; rotulo: string }[]> = {
  rad: [{ href: "/rad", rotulo: "Painel do RAD" }],
  das: [{ href: "/das", rotulo: "Apuração do mês" }, { href: "/das/configuracoes", rotulo: "Configurações" }],
};

/** Último módulo usado (só para o menu; não libera nada). */
export const COOKIE_MODULO = "teu-modulo";

export const infoModulo = (m: Modulo): InfoModulo => MODULOS.find((x) => x.id === m)!;

/** Telas que são só de um módulo. O resto (empresas, contas, avisos, municípios, início) é de todos. */
const DO_EMISSOR = ["/painel", "/notas", "/agendadas", "/tomadores", "/servicos", "/cadastros", "/simples-2027"];
/**
 * Telas do TEU BUSCA ADN (buscar no ADN, baixar em lote e conferir nos relatórios). O emissor completo também as tem.
 * /comecar é a trilha de primeiros passos de quem só busca e baixa.
 */
const DA_BUSCA = ["/importar", "/baixar", "/api/notas/lote", "/relatorios", "/comecar"];

const dentro = (caminho: string, base: string) => caminho === base || caminho.startsWith(`${base}/`);

/** Módulos que abrem esta tela (qualquer um deles basta). null = tela de todos. */
export function modulosDoCaminho(caminho: string): Modulo[] | null {
  const em = (base: string) => dentro(caminho, base);
  if (em("/rad") || em("/api/rad")) return ["rad"];
  if (em("/das") || em("/api/das")) return ["das"];
  if (DO_EMISSOR.some(em)) return ["emissor"];
  if (DA_BUSCA.some(em)) return ["emissor", "busca"];
  return null;
}

/** Módulo da tela para o menu: a tela da busca fica no emissor para quem tem o emissor. */
export function moduloDoCaminho(caminho: string): Modulo | null {
  return modulosDoCaminho(caminho)?.[0] ?? null;
}

type LinhaContaModulo = { modulo: string; liberado: boolean; ate: string | null };

/**
 * Módulos que valem hoje (hoje = AAAA-MM-DD em Brasília), na ordem da lista acima.
 * Quem tem o emissor já busca e baixa: a busca sozinha só aparece para quem não tem o emissor.
 */
export function modulosValendo(linhas: readonly LinhaContaModulo[], hoje: string): Modulo[] {
  const ok = new Set(linhas.filter((l) => l.liberado && (l.ate === null || l.ate >= hoje)).map((l) => l.modulo));
  if (ok.has("emissor")) ok.delete("busca");
  return MODULOS.map((m) => m.id).filter((id) => ok.has(id));
}

/** Módulo da tela aberta, para o menu: tela de todos fica no último módulo usado, ou no primeiro liberado. */
export function moduloDoMenu(caminho: string, modulos: readonly Modulo[], ultimo: Modulo | null): Modulo | null {
  const doCaminho = modulosDoCaminho(caminho)?.find((m) => modulos.includes(m));
  if (doCaminho) return doCaminho;
  if (ultimo && modulos.includes(ultimo)) return ultimo;
  return modulos[0] ?? null;
}

/** Para onde vai quem acabou de entrar: um módulo só, direto nele; dois ou mais, a tela de escolha. */
export function destinoAoEntrar(modulos: readonly Modulo[]): string {
  if (modulos.length === 1) return infoModulo(modulos[0]!).inicio;
  return "/inicio";
}
