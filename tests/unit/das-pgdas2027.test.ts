import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { comparar, lerValoresDevidos, montarDeclaracao, siafiDoIbge, ufDoIbge, valoresDoCalculo, type MontarDeclaracao } from "@/lib/das/pgdas2027";
import { corpoPedido, ErroReceita, lerResposta, obterToken } from "@/lib/das/receita-integra";
import { montarApuracao, janelaDoRbt12 } from "@/lib/das/apuracao";

const MATRIZ = "12345678000190";
const FILIAL = "12345678000270";
const SANTA_MARIA = "4316907";
const PORTO_ALEGRE = "4314902";

const base = (p: Partial<MontarDeclaracao> = {}): MontarDeclaracao => ({
  competencia: "2027-01-01",
  estabs: [{ cnpj: MATRIZ, cod_municipio: SANTA_MARIA }, { cnpj: FILIAL, cod_municipio: SANTA_MARIA }],
  notas: [],
  cativEmpresa: "07",
  issFixo: false,
  tipoDeclaracao: 1,
  primeiroPeriodo: false,
  historico: [],
  folhaDoMes: null,
  ...p,
});
const nota = (valor: string, extra: Record<string, unknown> = {}) => ({ valor_servico: valor, iss_retido: false, cativ_sn: null, estabelecimento: MATRIZ, municipioEstabelecimento: SANTA_MARIA, municipioIncidencia: SANTA_MARIA, ...extra });

describe("PGDAS-D 2027: declaração pelas notas", () => {
  it("município da Receita (SIAFI) e UF a partir do IBGE", () => {
    expect(siafiDoIbge("5300108")).toBe("9701"); // Brasília, como no exemplo da documentação
    expect(ufDoIbge(PORTO_ALEGRE)).toBe("RS");
    expect(siafiDoIbge("0000000")).toBeNull();
  });

  it("uma atividade por id; parcela por estabelecimento, município e ISS retido", () => {
    const d = montarDeclaracao(base({
      notas: [
        nota("1000.00"),
        nota("500.10"),
        nota("200.00", { iss_retido: true }),
        nota("300.00", { municipioIncidencia: PORTO_ALEGRE }),
        nota("400.00", { estabelecimento: FILIAL }),
        nota("50.00", { cativ_sn: "09" }),
        nota("80.00", { cativ_sn: "90" }),
      ],
      folhaDoMes: "1000.00",
    }));
    expect(d.pendencias).toEqual([]);
    const dados = d.dados!;
    expect(dados.cnpjCompleto).toBe(MATRIZ);
    expect(dados.pa).toBe(202701);
    expect(dados.declaracao.receitaPaMercadoInterno).toBe(2450.1);
    const [a7, a9] = dados.declaracao.atividades;
    expect(a7!.idAtividade).toBe(7);
    expect(a7!.valorAtividade).toBe(2400.1);
    expect(a7!.receitasAtividade).toHaveLength(4);
    const retida = a7!.receitasAtividade.find((r) => r.qualificacoesTributarias.length > 0)!;
    expect(retida.valor).toBe(200);
    expect(retida.qualificacoesTributarias).toEqual([{ codigoTributo: 1010, id: 13 }]);
    const outro = a7!.receitasAtividade.find((r) => r.codigoMunicipio)!;
    expect(outro.codigoMunicipio).toBe(siafiDoIbge(PORTO_ALEGRE));
    expect(outro.uf).toBe("RS");
    expect(a9!.idAtividade).toBe(9);
    expect(dados.declaracao.folhasSalario).toEqual([{ pa: 202701, valor: 1000 }]);
    expect(dados.declaracao.receitasBrutasAnteriores).toBeUndefined();
  });

  it("sem fator R não manda folha (MSG_ISN_045); com fator R e sem folha, pendência", () => {
    expect(montarDeclaracao(base({ notas: [nota("10.00")], folhaDoMes: "500" })).dados!.declaracao.folhasSalario).toBeUndefined();
    expect(montarDeclaracao(base({ notas: [nota("10.00", { cativ_sn: "09" })] })).pendencias.join()).toMatch(/fator R/);
  });

  it("nota sem atividade e competência de 2026 viram pendência", () => {
    expect(montarDeclaracao(base({ cativEmpresa: null, notas: [nota("10.00")] })).pendencias.join()).toMatch(/sem atividade/);
    expect(montarDeclaracao(base({ competencia: "2026-12-01", notas: [nota("10.00")] })).pendencias.join()).toMatch(/janeiro\/2027/);
  });

  it("1º período como optante manda as receitas e as folhas anteriores", () => {
    const d = montarDeclaracao(base({
      primeiroPeriodo: true,
      notas: [nota("10.00", { cativ_sn: "09" })],
      historico: [{ competencia: "2026-11-01", receita: "100.00", folha: "30.00" }, { competencia: "2026-12-01", receita: "200.50", folha: null }],
      folhaDoMes: "40",
    }));
    expect(d.dados!.declaracao.receitasBrutasAnteriores).toEqual([{ pa: 202611, valorInterno: 100, valorExterno: 0 }, { pa: 202612, valorInterno: 200.5, valorExterno: 0 }]);
    expect(d.dados!.declaracao.folhasSalario).toEqual([{ pa: 202611, valor: 30 }, { pa: 202701, valor: 40 }]);
  });
});

describe("PGDAS-D 2027: comparação com a Receita", () => {
  it("valores do nosso cálculo nos códigos da Receita (CBS 333333, IBS 2756)", () => {
    // CBS/IBS no DAS só a partir do PA 03/2027 (Resolução CGSN 200/2026); janela nova: fev/2026 a jan/2027
    const hist = janelaDoRbt12("2027-03-01").map((competencia) => ({ competencia, receita: "10000.00", folha: null }));
    const a = montarApuracao({ competencia: "2027-03-01", notas: [nota("10000.00")], historico: hist, cativEmpresa: "07", issFixo: false, inicioAtividade: null });
    const v = valoresDoCalculo(a);
    const codigos = v.map((x) => x.codigoTributo);
    expect(codigos).toContain(333333);
    expect(codigos).toContain(1010);
    expect(codigos).not.toContain(1003);
    const total = v.reduce((s, x) => s + x.valor, 0);
    expect(total.toFixed(2)).toBe(Number(a.total).toFixed(2));
  });

  it("bate só no centavo", () => {
    const c = comparar([{ codigoTributo: 1001, valor: 10 }, { codigoTributo: 1010, valor: 5 }], [{ codigoTributo: 1001, valor: 10 }, { codigoTributo: 1010, valor: 5.01 }]);
    expect(c.igual).toBe(false);
    expect(c.linhas.find((l) => l.codigoTributo === 1010)!.diferenca).toBe(0.01);
    expect(comparar([{ codigoTributo: 1001, valor: 10 }], [{ codigoTributo: 1001, valor: 10 }]).igual).toBe(true);
    expect(lerValoresDevidos([{ codigoTributo: 1001, valor: 23.2 }, { codigoTributo: "1010", valor: "120.6" }])).toEqual([{ codigoTributo: 1001, valor: 23.2 }, { codigoTributo: 1010, valor: 120.6 }]);
  });

  it("atividade 11 (locação) sai sem ISS no cálculo", () => {
    const hist = Array.from({ length: 12 }, (_, i) => ({ competencia: `2026-${String(i + 1).padStart(2, "0")}-01`, receita: "10000.00", folha: null }));
    const a = montarApuracao({ competencia: "2027-01-01", notas: [nota("1000.00", { cativ_sn: "11" })], historico: hist, cativEmpresa: "07", issFixo: false, inicioAtividade: null });
    expect(valoresDoCalculo(a).map((x) => x.codigoTributo)).not.toContain(1010);
  });
});

describe("Receita Integra: pedido e resposta", () => {
  it("corpo do pedido com dados em texto JSON", () => {
    const c = corpoPedido("gerarDas", "11222333000181", MATRIZ, { periodoApuracao: "202701" });
    expect(c.autorPedidoDados).toEqual({ numero: "11222333000181", tipo: 2 });
    expect(c.contribuinte).toEqual({ numero: MATRIZ, tipo: 2 });
    expect(c.pedidoDados).toMatchObject({ idSistema: "PGDASD2027", idServico: "GERARDAS12", versaoSistema: "1.0" });
    expect(JSON.parse(c.pedidoDados.dados)).toEqual({ periodoApuracao: "202701" });
    expect(corpoPedido("entregar", "12345678901", MATRIZ, {}).autorPedidoDados.tipo).toBe(1);
  });

  it("lê o dados da resposta e transforma erro de negócio em ErroReceita", () => {
    const ok = lerResposta(200, { status: 200, mensagens: [{ codigo: "Sucesso-PGDASD2027", texto: "ok" }], dados: "{\"idDeclaracao\":\"00000000202701001\"}" });
    expect(ok.dados).toEqual({ idDeclaracao: "00000000202701001" });
    expect(() => lerResposta(200, { status: "400", mensagens: [{ codigo: "Erro-PGDASD2027-MSG_ISN_035", texto: "Valores diferentes." }] })).toThrow(ErroReceita);
    expect(() => lerResposta(500, {})).toThrow(/500/);
  });

  it("token: client credentials e reaproveita por 1 hora", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ access_token: "T1", token_type: "Bearer", expires_in: 3600 }), { status: 200 }));
    const cred = { clientId: "id-teste-token", clientSecret: "s", documentoAutor: "11222333000181" };
    expect(await obterToken(cred, f as unknown as typeof fetch)).toBe("T1");
    expect(await obterToken(cred, f as unknown as typeof fetch)).toBe("T1");
    expect(f).toHaveBeenCalledTimes(1);
    const corpo = String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(corpo).toContain("grant_type=client_credentials");
    const recusa = vi.fn(async () => new Response(JSON.stringify({ error: "invalid_client" }), { status: 401 }));
    await expect(obterToken({ ...cred, clientId: "outro" }, recusa as unknown as typeof fetch)).rejects.toThrow(/Client ID/);
  });
});
