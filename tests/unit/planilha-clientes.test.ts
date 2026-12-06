import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { PlanilhaInvalida } from "@/lib/importacao/planilha";
import { gerarModeloClientes, lerPlanilhaClientes } from "@/lib/importacao/planilha-clientes";

describe("planilha de clientes (CPF, nome, e-mail, valor)", () => {
  it("reconhece títulos de outro sistema em qualquer ordem, CSV em ponto e vírgula, valor opcional", async () => {
    const csv = [
      "Relatório de alunos;;;",
      "Aluno;Mensalidade;CPF do aluno;E-mail",
      "Maria de Teste;R$ 120,00;529.982.247-25;MARIA@EXAMPLE.COM",
      "José Silva;;1234567890;",
      "Empresa X;1.350,50;11.222.333/0001-81;",
      ";;;",
    ].join("\n");
    const r = await lerPlanilhaClientes(Buffer.from(csv), "alunos.csv");
    expect(r.erros).toEqual([]);
    expect(r.linhas).toEqual([
      { linha: 3, tipoDocumento: "CPF", documento: "52998224725", nome: "Maria de Teste", email: "maria@example.com", valor: "120.00", descricao: null },
      { linha: 4, tipoDocumento: "CPF", documento: "01234567890", nome: "José Silva", email: null, valor: null, descricao: null },
      { linha: 5, tipoDocumento: "CNPJ", documento: "11222333000181", nome: "Empresa X", email: null, valor: "1350.50", descricao: null },
    ]);
  });

  it("aponta erros por linha e deixa as boas entrarem", async () => {
    const csv = ["CPF;Nome;Valor;E-mail", "11111111111;A;10;", "52998224725;;10;", "52998224725;B;abc;x@", "52998224725;C;0;"].join("\n");
    const r = await lerPlanilhaClientes(Buffer.from(csv), "a.csv");
    expect(r.linhas).toHaveLength(0);
    expect(r.erros.map((e) => `${e.linha}:${e.campo}`)).toEqual(["2:CPF ou CNPJ", "3:Nome", "4:E-mail", "4:Valor", "5:Valor"]);
  });

  it("recusa planilha sem as colunas de CPF e nome", async () => {
    await expect(lerPlanilhaClientes(Buffer.from("Valor;Descrição\n10;x"), "a.csv")).rejects.toThrow(PlanilhaInvalida);
  });

  it("o modelo .xlsx baixado é lido de volta (CPF numérico sem zero à esquerda)", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await gerarModeloClientes()) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("clientes")!;
    ws.addRow([1234567890, "FULANO", "", 99.9, "Mensalidade de dezembro"]);
    const r = await lerPlanilhaClientes(Buffer.from(await wb.xlsx.writeBuffer()), "modelo.xlsx");
    expect(r.erros).toEqual([]);
    expect(r.linhas).toHaveLength(2);
    expect(r.linhas[1]).toMatchObject({ documento: "01234567890", valor: "99.90", descricao: "Mensalidade de dezembro", email: null });
  });
});
