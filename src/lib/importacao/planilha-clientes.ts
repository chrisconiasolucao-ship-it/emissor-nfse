import ExcelJS from "exceljs";
import Papa from "papaparse";
import { dinheiro, lerValor } from "@/lib/money";
import { cnpjValido, cpfValido, PlanilhaInvalida, type ErroLinha } from "./planilha";

/**
 * Planilha simples de clientes para emitir as notas do mês (pedido do José, 06/12/2026; ex.: academia com
 * mensalidades). Uma linha por nota: CPF ou CNPJ, nome, e-mail (opcional), valor (opcional: vazio usa o valor
 * padrão do serviço) e descrição (opcional). O serviço é escolhido na tela, não vem na planilha.
 * O cabeçalho é reconhecido por nome, em qualquer ordem, para aceitar planilhas tiradas de outros sistemas
 * (ex.: "CPF", "Aluno", "Mensalidade").
 */
export type LinhaCliente = {
  linha: number;
  tipoDocumento: "CPF" | "CNPJ";
  documento: string;
  nome: string;
  email: string | null;
  /** "1234.56", ou null quando a planilha não trouxe valor */
  valor: string | null;
  descricao: string | null;
};
export type ResultadoClientes = { linhas: LinhaCliente[]; erros: ErroLinha[] };

export const MAX_LINHAS_CLIENTES = 500;

type Campo = "documento" | "nome" | "email" | "valor" | "descricao";

/** Nomes aceitos no cabeçalho, já sem acento, espaço e pontuação. */
const SINONIMOS: Record<Campo, string[]> = {
  documento: ["cpfcnpj", "cnpjcpf", "cpf", "cnpj", "cpfoucnpj", "documento", "doc", "cpfdocliente", "cpfdoaluno", "cpfdotomador", "tomadordocumento"],
  nome: ["nome", "nomecompleto", "cliente", "nomedocliente", "aluno", "nomedoaluno", "tomador", "nomedotomador", "tomadornome", "razaosocial", "sacado", "pagador"],
  email: ["email", "emaildocliente", "emaildoaluno", "tomadoremail", "correioeletronico"],
  valor: ["valor", "valorrs", "valordanota", "valordoservico", "mensalidade", "valordamensalidade", "valortotal", "total", "preco"],
  descricao: ["descricao", "descricaodoservico", "discriminacao", "historico", "referente", "observacao"],
};

export const COLUNAS_CLIENTES = [
  { titulo: "CPF ou CNPJ", obrigatoria: true, exemplo: "52998224725", ajuda: "Só números ou com pontos e traço. 11 dígitos é CPF; 14 é CNPJ." },
  { titulo: "Nome", obrigatoria: true, exemplo: "MARIA DE TESTE", ajuda: "Nome do cliente (aluno, paciente...). Cliente novo é cadastrado com este nome." },
  { titulo: "E-mail", obrigatoria: false, exemplo: "maria@example.com", ajuda: "Opcional. Usado para mandar a nota ao cliente." },
  { titulo: "Valor", obrigatoria: false, exemplo: "120,00", ajuda: "Opcional. Vazio usa o valor padrão do serviço escolhido na tela." },
  { titulo: "Descrição", obrigatoria: false, exemplo: "", ajuda: "Opcional. Vazio usa a descrição escolhida na tela (ou a do serviço)." },
] as const;

const so = (s: string) => s.replace(/\D/g, "");
const chave = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

type Celula = string | number | Date | boolean | null;

function texto(v: Celula): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString();
  return String(v).trim();
}

function campoDoTitulo(t: Celula): Campo | null {
  const k = chave(texto(t));
  if (!k) return null;
  for (const c of Object.keys(SINONIMOS) as Campo[]) if (SINONIMOS[c].includes(k)) return c;
  return null;
}

async function lerXlsx(arquivo: Buffer): Promise<Celula[][]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(arquivo as unknown as ArrayBuffer);
  } catch {
    throw new PlanilhaInvalida("Não consegui abrir o arquivo como .xlsx. Se veio de outro sistema, salve como .xlsx ou .csv e tente de novo.");
  }
  const ws = wb.getWorksheet("clientes") ?? wb.worksheets[0];
  if (!ws) throw new PlanilhaInvalida("A planilha não tem abas.");
  const linhas: Celula[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const vals: Celula[] = [];
    for (let i = 1; i <= Math.max(row.cellCount, 1); i++) {
      const v = row.getCell(i).value as unknown;
      if (v && typeof v === "object" && !(v instanceof Date)) {
        const o = v as { text?: string; result?: unknown; richText?: { text: string }[]; hyperlink?: string };
        vals.push(o.richText ? o.richText.map((r) => r.text).join("") : ((o.text ?? o.result ?? null) as Celula));
      } else vals.push((v ?? null) as Celula);
    }
    linhas[n - 1] = vals;
  });
  return Array.from(linhas, (l) => l ?? []);
}

function lerCsv(arquivo: Buffer): Celula[][] {
  let s = arquivo.toString("utf8");
  // CSV salvo pelo Excel em português costuma vir em Latin-1: caractere de substituição indica isso
  if (s.includes("�")) s = arquivo.toString("latin1");
  const r = Papa.parse<string[]>(s.replace(/^﻿/, ""), { skipEmptyLines: false, delimiter: "" });
  return r.data;
}

/** Valor da célula: number da planilha ou texto "1.234,56" / "R$ 120,00". */
function lerValorCelula(v: Celula): string {
  if (typeof v === "number") return dinheiro(v);
  return dinheiro(texto(v));
}

export async function lerPlanilhaClientes(arquivo: Buffer, nomeArquivo: string, maximo = MAX_LINHAS_CLIENTES): Promise<ResultadoClientes> {
  const ext = nomeArquivo.toLowerCase().split(".").pop();
  let bruto: Celula[][];
  if (ext === "xlsx") bruto = await lerXlsx(arquivo);
  else if (ext === "csv" || ext === "txt") bruto = lerCsv(arquivo);
  else throw new PlanilhaInvalida("Envie a planilha em .xlsx ou .csv.");

  // o cabeçalho é a primeira linha (entre as 10 primeiras) que tem a coluna do CPF/CNPJ e a do nome
  let iCab = -1;
  let mapa: Partial<Record<Campo, number>> = {};
  for (let i = 0; i < Math.min(bruto.length, 10); i++) {
    const m: Partial<Record<Campo, number>> = {};
    (bruto[i] ?? []).forEach((t, j) => {
      const c = campoDoTitulo(t);
      if (c && m[c] === undefined) m[c] = j;
    });
    if (m.documento !== undefined && m.nome !== undefined) {
      iCab = i;
      mapa = m;
      break;
    }
  }
  if (iCab < 0) {
    throw new PlanilhaInvalida("Não achei as colunas da planilha. A primeira linha precisa ter os títulos, pelo menos \"CPF ou CNPJ\" e \"Nome\" (e, se tiver, \"E-mail\", \"Valor\" e \"Descrição\"). Baixe o modelo para ver como fica.");
  }

  const cel = (l: Celula[], c: Campo): Celula => (mapa[c] === undefined ? null : (l[mapa[c]!] ?? null));
  const corpo = bruto
    .map((l, i) => ({ l: l ?? [], n: i + 1 }))
    .slice(iCab + 1)
    .filter(({ l }) => l.some((v) => texto(v) !== ""));
  if (corpo.length === 0) throw new PlanilhaInvalida("A planilha não tem clientes embaixo dos títulos.");
  if (corpo.length > maximo) throw new PlanilhaInvalida(`A planilha tem ${corpo.length} linhas; o limite é ${maximo} por arquivo. Divida em arquivos menores.`);

  const erros: ErroLinha[] = [];
  const linhas: LinhaCliente[] = [];
  for (const { l, n } of corpo) {
    const antes = erros.length;
    const erro = (campo: string, mensagem: string) => erros.push({ linha: n, campo, mensagem });

    const bruta = so(texto(cel(l, "documento")));
    let tipo: "CPF" | "CNPJ" = "CPF";
    let doc = bruta;
    if (!bruta) erro("CPF ou CNPJ", "vazio");
    else if (bruta.length <= 11) {
      doc = bruta.padStart(11, "0"); // Excel apaga zero à esquerda de célula numérica
      if (!cpfValido(doc)) erro("CPF ou CNPJ", `CPF ${texto(cel(l, "documento"))} inválido`);
    } else if (bruta.length <= 14) {
      tipo = "CNPJ";
      doc = bruta.padStart(14, "0");
      if (!cnpjValido(doc)) erro("CPF ou CNPJ", `CNPJ ${texto(cel(l, "documento"))} inválido`);
    } else erro("CPF ou CNPJ", "tem dígitos demais");

    const nome = texto(cel(l, "nome")).replace(/\s+/g, " ");
    if (!nome) erro("Nome", "vazio");
    else if (nome.length > 300) erro("Nome", "mais de 300 caracteres");

    const email = texto(cel(l, "email")).toLowerCase() || null;
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) erro("E-mail", `e-mail ${email} inválido (deixe vazio se não tiver)`);

    let valor: string | null = null;
    const vCel = cel(l, "valor");
    if (texto(vCel) !== "") {
      try {
        valor = lerValorCelula(vCel);
        if (!lerValor(valor).greaterThan(0)) erro("Valor", "precisa ser maior que zero");
      } catch {
        erro("Valor", `valor ${texto(vCel)} inválido`);
      }
    }

    const descricao = texto(cel(l, "descricao")) || null;
    if (descricao && descricao.length > 2000) erro("Descrição", "mais de 2000 caracteres");

    if (erros.length === antes) linhas.push({ linha: n, tipoDocumento: tipo, documento: doc, nome, email, valor, descricao });
  }
  return { linhas, erros };
}

export async function gerarModeloClientes(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Teu Emissor";
  const ws = wb.addWorksheet("clientes");
  ws.addRow(COLUNAS_CLIENTES.map((c) => c.titulo));
  ws.addRow(COLUNAS_CLIENTES.map((c) => c.exemplo));
  ws.getRow(1).font = { bold: true };
  COLUNAS_CLIENTES.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = i === 4 ? 40 : 22;
    col.numFmt = "@"; // texto: CPF/CNPJ não perde zero à esquerda
  });
  const ajuda = wb.addWorksheet("instrucoes");
  ajuda.addRow(["Coluna", "O que preencher", "Obrigatória"]);
  for (const c of COLUNAS_CLIENTES) ajuda.addRow([c.titulo, c.ajuda, c.obrigatoria ? "sim" : "não"]);
  ajuda.addRow([]);
  ajuda.addRow([`Uma linha por nota, até ${MAX_LINHAS_CLIENTES} por arquivo. Apague a linha de exemplo antes de importar.`]);
  ajuda.addRow(["O serviço (ex.: mensalidade) e a competência você escolhe na tela, depois de enviar a planilha."]);
  ajuda.addRow(["Planilha de outro sistema também serve: basta ter na primeira linha os títulos CPF (ou CNPJ) e Nome; E-mail, Valor e Descrição são opcionais."]);
  ajuda.getRow(1).font = { bold: true };
  ajuda.getColumn(1).width = 16;
  ajuda.getColumn(2).width = 80;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
