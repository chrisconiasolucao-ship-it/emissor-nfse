import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractText, getDocumentProxy } from "unpdf";
import { acharLinhaDigitavel, acharPagador, BoletoIlegivel, barrasDaLinha, lerBoleto, linhaDasBarras, linhaFormatada, linhaValida, modulo11Barras, vencimentoDoFator } from "@/lib/boletos/ler-boleto";
import { casarBoleto, type Candidato } from "@/lib/boletos/casar";

/** Monta uma linha digitável válida (banco 341, moeda 9) com fator e valor dados. */
function linha(fator: number, centavos: number, livre = "1570000001234567890123456"): string {
  const semDv = `3419${String(fator).padStart(4, "0")}${String(centavos).padStart(10, "0")}${livre}`;
  const dv = modulo11Barras(semDv);
  return linhaDasBarras(`${semDv.slice(0, 4)}${dv}${semDv.slice(4)}`);
}

const EMPRESA = "11222333000181"; // CNPJ válido de exemplo
const CPF_PAGADOR = "52998224725";

describe("linha digitável", () => {
  it("ida e volta entre código de barras e linha, com DVs certos", () => {
    const l = linha(1300, 15000);
    expect(linhaValida(l)).toBe(true);
    expect(linhaDasBarras(barrasDaLinha(l))).toBe(l);
    const errada = l.slice(0, 40) + ((Number(l[40]) + 1) % 10) + l.slice(41);
    expect(linhaValida(errada)).toBe(false);
  });

  it("acha a linha formatada no texto, com pontos e espaços", () => {
    const l = linha(1300, 15000);
    expect(acharLinhaDigitavel(`Recibo do pagador\n${linhaFormatada(l)}\nLocal de pagamento`)).toBe(l);
    expect(acharLinhaDigitavel(`código ${barrasDaLinha(l)} fim`)).toBe(l);
  });

  it("vencimento pelo fator novo (desde 22/02/2025) e pelo antigo", () => {
    expect(vencimentoDoFator(1000, new Date("2026-12-07"))).toBe("2025-02-22");
    expect(vencimentoDoFator(1690, new Date("2026-12-07"))).toBe("2027-01-13");
    expect(vencimentoDoFator(9999, new Date("2025-01-01"))).toBe("2025-02-21");
    expect(vencimentoDoFator(0)).toBeNull();
  });
});

describe("pagador", () => {
  it("ignora o CNPJ da empresa (beneficiário) e fica com o do pagador", () => {
    const t = "Beneficiário: ACADEMIA LTDA CNPJ 11.222.333/0001-81\nPagador: MARIA DA SILVA CPF: 529.982.247-25\nRua X";
    expect(acharPagador(t, EMPRESA)).toBe(CPF_PAGADOR);
  });

  it("com sacador avalista, prefere o que está depois de Pagador", () => {
    const t = "Pagador JOÃO 529.982.247-25\nSacador/Avalista: BANCO 60.701.190/0001-04\nBeneficiário 11.222.333/0001-81";
    expect(acharPagador(t, EMPRESA)).toBe(CPF_PAGADOR);
  });

  it("CPF inválido não conta", () => {
    expect(acharPagador("Pagador X CPF 111.222.333-44", EMPRESA)).toBeNull();
  });
});

describe("lerBoleto", () => {
  it("lê valor, vencimento e pagador", () => {
    const l = linha(1690, 15000);
    const b = lerBoleto(`Beneficiário ACADEMIA 11.222.333/0001-81\nPagador MARIA 529.982.247-25\n${linhaFormatada(l)}`, EMPRESA, new Date("2026-12-07"));
    expect(b).toEqual({ linhaDigitavel: l, valor: "150.00", vencimento: "2027-01-13", pagador: CPF_PAGADOR });
  });

  it("PDF sem texto (escaneado) avisa", () => {
    expect(() => lerBoleto("  ", EMPRESA)).toThrow(BoletoIlegivel);
  });

  it("lê de um PDF de verdade (texto extraído pelo unpdf)", async () => {
    const l = linha(1690, 9990);
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const p = pdf.addPage([595, 842]);
    const linhas = ["Beneficiario: ACADEMIA LTDA - CNPJ 11.222.333/0001-81", "Pagador: MARIA DA SILVA - CPF 529.982.247-25", linhaFormatada(l), "Vencimento 12/01/2027  Valor R$ 99,90"];
    linhas.forEach((t, i) => p.drawText(t, { x: 40, y: 780 - i * 24, size: 11, font }));
    const texto = (await extractText(await getDocumentProxy(new Uint8Array(await pdf.save())), { mergePages: true })).text;
    const b = lerBoleto(texto, EMPRESA, new Date("2026-12-07"));
    expect(b.valor).toBe("99.90");
    expect(b.vencimento).toBe("2027-01-13");
    expect(b.pagador).toBe(CPF_PAGADOR);
  });
});

describe("casarBoleto", () => {
  const c = (x: Partial<Candidato>): Candidato => ({ tipo: "recorrencia", id: "r1", documento: CPF_PAGADOR, valor: "150.00", nome: "Maria", ...x });

  it("um só candidato com CPF e valor iguais: liga", () => {
    expect(casarBoleto({ pagador: CPF_PAGADOR, valor: "150.00" }, [c({}), c({ id: "r2", documento: "11144477735" })])).toEqual({ ligar: c({}) });
  });

  it("dois candidatos iguais: conferir", () => {
    const r = casarBoleto({ pagador: CPF_PAGADOR, valor: "150.00" }, [c({}), c({ id: "r2" })]);
    expect("motivo" in r && r.motivo).toMatch(/mais de uma/);
  });

  it("valor diferente: conferir com o motivo", () => {
    const r = casarBoleto({ pagador: CPF_PAGADOR, valor: "150.00" }, [c({ valor: "140.00" })]);
    expect("motivo" in r && r.motivo).toMatch(/R\$\s?150,00.*R\$\s?140,00/);
  });

  it("sem pagador lido: conferir", () => {
    const r = casarBoleto({ pagador: null, valor: "150.00" }, [c({})]);
    expect("motivo" in r && r.motivo).toMatch(/CPF\/CNPJ/);
  });
});

describe("lerZip (vários boletos num ZIP)", () => {
  it("lê os PDFs do ZIP e ignora o resto", async () => {
    const { EscritorZip } = await import("@/lib/zip/zip");
    const { lerZip } = await import("@/lib/zip/ler-zip");
    const z = new EscritorZip();
    const partes = [z.adicionar("pasta/boleto Maria.pdf", new TextEncoder().encode("%PDF-1.4 maria".repeat(50))), z.adicionar("leia.txt", new TextEncoder().encode("x")), z.finalizar()];
    const zip = new Uint8Array(partes.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of partes) { zip.set(p, o); o += p.length; }
    const lidos = await lerZip(zip, (n) => n.toLowerCase().endsWith(".pdf"));
    expect(lidos.map((a) => a.nome)).toEqual(["boleto Maria.pdf"]);
    expect(new TextDecoder().decode(lidos[0]!.dados)).toBe("%PDF-1.4 maria".repeat(50));
  });
});

describe("e-mail da nota agendada espera o boleto", () => {
  it("espera até 3 dias só quando o agendamento manda boleto e ele ainda não veio", async () => {
    const { esperaBoleto } = await import("@/lib/recorrentes/gerar");
    const agora = Date.parse("2026-12-10T12:00:00Z");
    const n = (h: number, esperar: boolean) => ({ autorizada_em: new Date(agora - h * 3_600_000).toISOString(), recorrencia: { esperar_boleto: esperar } });
    expect(esperaBoleto(n(1, true), false, agora)).toBe(true);
    expect(esperaBoleto(n(1, true), true, agora)).toBe(false);
    expect(esperaBoleto(n(1, false), false, agora)).toBe(false);
    expect(esperaBoleto(n(73, true), false, agora)).toBe(false);
  });
});
