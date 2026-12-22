export type DadosCep = { logradouro: string; bairro: string; codMunicipio: string | null; cidade: string; uf: string };

type Resposta = Record<string, unknown> & { erro?: boolean | string };
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Consulta o CEP no ViaCEP (traz o código IBGE do município) e, se falhar, na BrasilAPI. null = não achou. */
export async function consultarCep(cep: string, fetcher: typeof fetch = fetch, limiteMs = 5_000): Promise<DadosCep | null> {
  for (const url of [`https://viacep.com.br/ws/${cep}/json/`, `https://brasilapi.com.br/api/cep/v2/${cep}`]) {
    try {
      const r = await fetcher(url, { signal: AbortSignal.timeout(limiteMs), headers: { Accept: "application/json" } });
      if (!r.ok) continue;
      const c = (await r.json()) as Resposta;
      const cidade = s(c.localidade) || s(c.city);
      if (c.erro || !cidade) continue;
      return { logradouro: s(c.logradouro) || s(c.street), bairro: s(c.bairro) || s(c.neighborhood), codMunicipio: /^\d{7}$/.test(s(c.ibge)) ? s(c.ibge) : null, cidade, uf: s(c.uf) || s(c.state) };
    } catch { /* próxima base */ }
  }
  return null;
}
