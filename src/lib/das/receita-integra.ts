import "server-only";
import { createHash } from "node:crypto";

/**
 * Cliente da API do PGDAS-D 2027 (Receita Integra). Gratuita; acesso por OAuth 2.0 client credentials:
 * o Client ID e o Client Secret são gerados em consumo.tributos.gov.br e o token vale 1 hora. Quem pede (autor) é o
 * titular da credencial: o escritório (a Receita confere a procuração eletrônica de cada empresa) ou a própria empresa
 * (autor igual ao contribuinte, sem procuração).
 * Endereços trocáveis na Vercel (RECEITA_TOKEN_URL, PGDAS_API_URL), caso a Receita mude.
 */
const TOKEN_URL = () => process.env.RECEITA_TOKEN_URL?.trim() || "https://api.receitafederal.gov.br/token";
const API_URL = () => (process.env.PGDAS_API_URL?.trim() || "https://api.receitafederal.gov.br/pgdasd2027/v1").replace(/\/$/, "");

export type CredencialReceita = { clientId: string; clientSecret: string; documentoAutor: string };
export type Mensagem = { codigo: string; texto: string };

export const SERVICOS = {
  entregar: { caminho: "entregar-declaracao", idServico: "TRANSDECLARACAO11" },
  gerarDas: { caminho: "gerar-das", idServico: "GERARDAS12" },
  consultar: { caminho: "consultar-declaracao-recibo", idServico: "CONSDECREC13" },
} as const;
export type Servico = keyof typeof SERVICOS;

export class ErroReceita extends Error {
  constructor(message: string, readonly mensagens: Mensagem[] = [], readonly status: number | null = null) {
    super(message);
    this.name = "ErroReceita";
  }
}

const tokens = new Map<string, { token: string; expira: number }>();
/** O token guardado só serve para o mesmo par: Client ID certo com Client Secret errado não pode aproveitar o de outro. */
const chaveToken = (c: CredencialReceita) => createHash("sha256").update(JSON.stringify([c.clientId, c.clientSecret])).digest("hex");

export async function obterToken(c: CredencialReceita, f: typeof fetch = fetch): Promise<string> {
  const guardado = tokens.get(chaveToken(c));
  if (guardado && guardado.expira > Date.now() + 60_000) return guardado.token;
  let r: Response;
  try {
    r = await f(TOKEN_URL(), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId, client_secret: c.clientSecret }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ErroReceita("A Receita não respondeu ao pedido de acesso (token). Tente de novo em alguns minutos.");
  }
  const corpo = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number; error_description?: string } | null;
  if (!r.ok || !corpo?.access_token) {
    throw new ErroReceita(r.status === 400 || r.status === 401
      ? "A Receita recusou o Client ID ou o Client Secret. Confira a credencial em TEU DAS › Configurações."
      : `A Receita recusou o pedido de acesso (${r.status}${corpo?.error_description ? `: ${corpo.error_description}` : ""}).`, [], r.status);
  }
  tokens.set(chaveToken(c), { token: corpo.access_token, expira: Date.now() + (Number(corpo.expires_in) || 3600) * 1000 });
  return corpo.access_token;
}

/** CPF tem 11 dígitos (tipo 1), CNPJ 14 (tipo 2). */
const tipoDoc = (d: string) => (d.length === 11 ? 1 : 2);

/** Corpo do pedido: autor (titular da credencial), contribuinte (CNPJ da matriz) e o "dados" como texto JSON. */
export function corpoPedido(servico: Servico, documentoAutor: string, cnpjContribuinte: string, dados: unknown) {
  return {
    autorPedidoDados: { numero: documentoAutor, tipo: tipoDoc(documentoAutor) },
    contribuinte: { numero: cnpjContribuinte, tipo: 2 },
    pedidoDados: { idSistema: "PGDASD2027", idServico: SERVICOS[servico].idServico, versaoSistema: "1.0", dados: JSON.stringify(dados) },
  };
}

/** Lê a resposta: status, mensagens e o "dados" (texto JSON) já convertido. Erro de negócio vira ErroReceita. */
export function lerResposta(httpStatus: number, corpo: unknown): { mensagens: Mensagem[]; dados: unknown } {
  const c = (corpo ?? {}) as { status?: unknown; mensagens?: unknown; dados?: unknown };
  const mensagens: Mensagem[] = Array.isArray(c.mensagens)
    ? c.mensagens.map((m) => ({ codigo: String((m as Mensagem).codigo ?? ""), texto: String((m as Mensagem).texto ?? "") }))
    : [];
  const status = Number(c.status ?? httpStatus);
  const erros = mensagens.filter((m) => /^(erro|error)/i.test(m.codigo));
  if (httpStatus >= 400 || status >= 400 || erros.length > 0) {
    const texto = (erros.length ? erros : mensagens).map((m) => m.texto).filter(Boolean).join(" ");
    throw new ErroReceita(texto || `A Receita devolveu erro ${status || httpStatus}.`, mensagens, status || httpStatus);
  }
  let dados: unknown = c.dados ?? null;
  if (typeof dados === "string" && dados.trim()) {
    try { dados = JSON.parse(dados); } catch { /* fica o texto */ }
  }
  return { mensagens, dados };
}

export async function chamarPgdas(servico: Servico, c: CredencialReceita, cnpjContribuinte: string, dados: unknown, f: typeof fetch = fetch) {
  const token = await obterToken(c, f);
  let r: Response;
  try {
    r = await f(`${API_URL()}/${SERVICOS[servico].caminho}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(corpoPedido(servico, c.documentoAutor, cnpjContribuinte, dados)),
      signal: AbortSignal.timeout(50_000),
    });
  } catch {
    throw new ErroReceita("A Receita não respondeu a tempo. Antes de mandar de novo, confira no PGDAS-D se a declaração não entrou.");
  }
  if (r.status === 401) tokens.delete(chaveToken(c));
  const corpo = await r.json().catch(() => null);
  if (corpo === null) throw new ErroReceita(`A Receita devolveu uma resposta que não deu para ler (HTTP ${r.status}).`, [], r.status);
  return lerResposta(r.status, corpo);
}
