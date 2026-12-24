import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { ambienteAsaas, corpoCliente, encerrarAssinatura, garantirAssinatura, pagamentosDaAssinatura } from "@/lib/cobranca/asaas";
import { avisoMensalidade, faixaPara, travada, vencimentoSugerido, type Fatura } from "@/lib/cobranca/regras";

const regra = { situacao: "ativa", trava_atraso: true, tolerancia_dias: 10, prazo_ate: null };
const fatura = (situacao: string, vencimento: string): Fatura => ({ asaas_id: vencimento, situacao, valor: 49.9, vencimento, pago_em: null, link: "https://www.asaas.com/i/x" });
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const A = { url: "https://api-sandbox.asaas.com/v3", chave: "$aact_hmlg_x" };

describe("mensalidade: trava e avisos", () => {
  it("emite até o 10º dia de atraso e para no 11º", () => {
    const fs = [fatura("OVERDUE", "2027-01-10")];
    expect(travada(regra, fs, "2027-01-20")).toBe(false);
    expect(travada(regra, fs, "2027-01-21")).toBe(true);
  });
  it("paga, em aberto, sem trava ou com prazo combinado não para", () => {
    expect(travada(regra, [fatura("RECEIVED", "2027-01-10")], "2027-03-01")).toBe(false);
    expect(travada(regra, [fatura("PENDING", "2027-01-10")], "2027-03-01")).toBe(false);
    expect(travada({ ...regra, trava_atraso: false }, [fatura("OVERDUE", "2027-01-10")], "2027-03-01")).toBe(false);
    expect(travada({ ...regra, prazo_ate: "2027-03-01" }, [fatura("OVERDUE", "2027-01-10")], "2027-03-01")).toBe(false);
    expect(travada({ ...regra, prazo_ate: "2027-03-01" }, [fatura("OVERDUE", "2027-01-10")], "2027-03-02")).toBe(true);
  });
  it("avisa 5 dias antes, no atraso e na parada", () => {
    expect(avisoMensalidade(regra, [fatura("PENDING", "2027-01-10")], "2027-01-04")).toBeNull();
    expect(avisoMensalidade(regra, [fatura("PENDING", "2027-01-10")], "2027-01-05")?.tipo).toBe("vence");
    expect(avisoMensalidade(regra, [fatura("OVERDUE", "2027-01-10"), fatura("PENDING", "2027-02-10")], "2027-01-12")).toMatchObject({ tipo: "atrasada", emiteAte: "2027-01-20" });
    expect(avisoMensalidade(regra, [fatura("OVERDUE", "2027-01-10")], "2027-01-21")?.tipo).toBe("travada");
  });
  it("faixa pela quantidade e 1º vencimento pela cortesia", () => {
    const fx = [{ ate_empresas: 30, valor: "300" }, { ate_empresas: 10, valor: "150" }];
    expect(faixaPara(fx, 10)?.valor).toBe("150");
    expect(faixaPara(fx, 11)?.valor).toBe("300");
    expect(faixaPara(fx, 31)).toBeNull();
    expect(vencimentoSugerido("2027-02-01", "2026-12-23")).toBe("2027-02-01");
    expect(vencimentoSugerido("2026-12-01", "2026-12-23")).toBe("2026-12-30");
  });
});

describe("cliente do Asaas", () => {
  it("site de teste recusa chave real e vice-versa", () => {
    expect(ambienteAsaas("$aact_hmlg_x", "restrita").url).toContain("sandbox");
    expect(ambienteAsaas("$aact_prod_x", "producao").url).toBe("https://api.asaas.com/v3");
    expect(() => ambienteAsaas("$aact_prod_x", "restrita")).toThrow(/teste/);
    expect(() => ambienteAsaas("$aact_hmlg_x", "producao")).toThrow(/real/);
    expect(() => ambienteAsaas(undefined, "producao")).toThrow(/ASAAS_API_KEY/);
  });
  it("tentar de novo acha a assinatura e não cria outra", async () => {
    const f = vi.fn(async () => resposta({ data: [{ id: "sub_1" }] }));
    const d = { clienteId: "cus_1", valor: "49.90", vencimento: "2027-01-10", descricao: "x" };
    expect(await garantirAssinatura(A, d, "ref", f as unknown as typeof fetch)).toBe("sub_1");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("cria mensal, com multa e juros no atraso e o cliente escolhendo como paga", async () => {
    const f = vi.fn(async (_u: string, i: RequestInit) => (i.method === "GET" ? resposta({ data: [] }) : resposta({ id: "sub_2" })));
    await garantirAssinatura(A, { clienteId: "cus_1", valor: "49.90", vencimento: "2027-01-10", descricao: "x" }, "ref", f as unknown as typeof fetch);
    expect(JSON.parse(String(f.mock.calls[1]![1].body))).toMatchObject({ customer: "cus_1", billingType: "UNDEFINED", value: 49.9, cycle: "MONTHLY", nextDueDate: "2027-01-10", externalReference: "ref", fine: { value: 2, type: "PERCENTAGE" }, interest: { value: 1 } });
  });
  it("lê todas as páginas, aceita assinatura já removida e mostra o motivo da recusa", async () => {
    const f = vi.fn(async (u: string) => resposta(u.includes("offset=0") ? { data: [{ id: "a" }], hasMore: true } : { data: [{ id: "b" }], hasMore: false }));
    expect((await pagamentosDaAssinatura(A, "s", f as unknown as typeof fetch)).map((p) => p.id)).toEqual(["a", "b"]);
    await expect(encerrarAssinatura(A, "s", (async () => resposta({}, 404)) as unknown as typeof fetch)).resolves.toBeUndefined();
    await expect(encerrarAssinatura(A, "s", (async () => resposta({ errors: [{ description: "CNPJ inválido." }] }, 400)) as unknown as typeof fetch)).rejects.toThrow("CNPJ inválido.");
  });
  it("celular e fixo nos campos certos", () => {
    const p = { nome: "X", documento: "1", email: "x@x.com" };
    expect(corpoCliente({ ...p, telefone: "+55 (55) 99922-9619" }, "r")).toMatchObject({ mobilePhone: "55999229619" });
    expect(corpoCliente({ ...p, telefone: "(55) 3221-0000" }, "r")).toMatchObject({ phone: "5532210000" });
  });
});
