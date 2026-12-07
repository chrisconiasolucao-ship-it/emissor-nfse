import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { abrirPfx, CertificadoVencido, SenhaCertificadoInvalida } from "@/lib/crypto/pfx";
import { montarIdDps } from "@/lib/nfse/dps-id";
import { ErroTecnicoSefin } from "@/lib/nfse/erros-sefin";
import { horaDeEmissao, rodarFila, type ClienteSefin, type NotaNaFila, type Portas } from "@/lib/fila/worker";

const pfx = readFileSync(resolve(__dirname, "../fixtures/cert-teste.pfx"));
const aberto = abrirPfx(pfx, "senha-de-teste");
const nfse170 = readFileSync(resolve(__dirname, "../fixtures/nfse-170.xml"), "utf8");
const CHAVE = "43016022112223330001810000000000000170260000000001";

function nota(i: number, tentativas = 0, empresaId = "A"): NotaNaFila {
  return { empresaId, id: `n${i}`, serieDps: "900", numeroDps: BigInt(i), idDps: montarIdDps("4301602", "11222333000181", "900", i), tentativas };
}

function montar(opts: { fila: NotaNaFila[]; sefin?: Partial<ClienteSefin>; abrir?: () => never; municipioAtivo?: boolean }) {
  const log: string[] = [];
  let relogio = new Date("2026-11-26T12:00:00Z").getTime();
  const fila = [...opts.fila];
  const pausadas = new Set<string>();
  const sefin: ClienteSefin = {
    consultarDps: async () => null,
    emitir: async () => ({ tipo: "autorizada", chaveAcesso: CHAVE, nfseXml: nfse170, alertas: [] }),
    baixarNfse: async () => nfse170,
    ...opts.sefin,
  };
  const p: Portas = {
    agora: () => new Date((relogio += 1000)),
    ambiente: "restrita",
    retryMinutos: [5, 15, 60],
    pegarProximaNota: async () => {
      const i = fila.findIndex((n) => !pausadas.has(n.empresaId));
      return i < 0 ? null : fila.splice(i, 1)[0]!;
    },
    carregarContexto: async () => ({
      empresa: { cnpj: "11222333000181", codMunicipio: "4301602", opSimpNac: 3, aliquotaSimples: "6.00" },
      municipio: { codIbge: "4301602", nome: "Bagé", uf: "RS", ativoOperacional: opts.municipioAtivo ?? true, emissorNacional: true },
      competencia: "2026-11-01",
      dados: {
        tomador: { tipoDocumento: "CPF", documento: "52998224725", nome: "MARIA DE TESTE" },
        servico: { codMunicipioPrestacao: "4301602", codigoTributacaoNacional: "010601", descricao: "Assessoria" },
        valores: { valorServico: "1350.00", issRetido: false },
      },
    }),
    abrirCertificado: async () => {
      if (opts.abrir) opts.abrir();
      return { pfx, senha: "senha-de-teste", aberto };
    },
    sefin: () => sefin,
    guardarDocumento: async (n, tipo) => {
      log.push(`doc:${n.id}:${tipo}`);
      return `${tipo}-${n.id}`;
    },
    reagendar: async (n, erro) => {
      log.push(`reagendar:${n.id}:${erro}`);
      return "na_fila";
    },
    marcarRejeitada: async (n, codigo) => void log.push(`rejeitada:${n.id}:${codigo}`),
    marcarAutorizada: async (n, a) => void log.push(`autorizada:${n.id}:${a.numeroNfse}:${a.danfseDocumentoId}`),
    pausarEmpresa: async (e, motivo) => {
      pausadas.add(e);
      log.push(`pausar:${e}:${motivo}`);
    },
    devolverParaFila: async (n) => void log.push(`devolver:${n.id}`),
    renumerarDps: async (n) => {
      const numero = n.numeroDps + 100n;
      const idDps = montarIdDps("4301602", "11222333000181", "900", Number(numero));
      fila.unshift({ ...n, numeroDps: numero, idDps });
      log.push(`renumerar:${n.id}:${numero}`);
      return idDps;
    },
    registrarUsoCertificado: async (n) => void log.push(`uso_cert:${n.id}`),
    auditar: async (n, acao) => void log.push(`auditar:${n.id}:${acao}`),
    registrarSubstituicao: async (n, sub) => void log.push(`substituiu:${sub.notaId}->${n.id}`),
  };
  return { p, log };
}

describe("worker de emissão", () => {
  it("AT-008: processa uma nota por vez, em ordem, registrando o uso do certificado (AT-012)", async () => {
    const { p, log } = montar({ fila: [nota(1), nota(2)] });
    const r = await rodarFila(p, 50_000);
    expect(r.map((x) => x.resultado)).toEqual(["autorizada", "autorizada"]);
    expect(log.filter((l) => l.startsWith("uso_cert"))).toEqual(["uso_cert:n1", "uso_cert:n2"]);
    expect(log).toContain("autorizada:n1:170:danfse-n1");
    expect(log.indexOf("uso_cert:n1")).toBeLessThan(log.indexOf("uso_cert:n2"));
  });
  it("respeita o orçamento de tempo", async () => {
    const { p } = montar({ fila: [nota(1), nota(2), nota(3)] });
    const r = await rodarFila(p, 9_500, 8_000);
    expect(r).toHaveLength(1);
  });
  it.each([
    ["vencido", () => { throw new CertificadoVencido(new Date("2026-01-01")); }],
    ["senha errada", () => { throw new SenhaCertificadoInvalida(); }],
  ])("AT-007: certificado %s pausa a empresa, devolve a nota e não envia", async (_n, abrir) => {
    let enviou = false;
    const { p, log } = montar({ fila: [nota(1), nota(2)], abrir: abrir as () => never, sefin: { emitir: async () => { enviou = true; throw new Error("não devia"); } } });
    const r = await rodarFila(p, 50_000);
    expect(r).toHaveLength(1); // a 2ª nota da empresa pausada não é pega
    expect(r[0]!.resultado).toBe("empresa_pausada");
    expect(log.some((l) => l.startsWith("pausar:A"))).toBe(true);
    expect(log).toContain("devolver:n1");
    expect(enviou).toBe(false);
  });
  it("consulta a DPS antes de reenviar e reaproveita a NFS-e já autorizada (sem nota em dobro)", async () => {
    let emitiu = 0;
    const { p } = montar({ fila: [nota(5, 1)], sefin: { consultarDps: async () => CHAVE, emitir: async () => { emitiu++; throw new Error("x"); } } });
    const r = await rodarFila(p, 50_000);
    expect(r[0]).toMatchObject({ resultado: "autorizada", chave: CHAVE, reaproveitada: true });
    expect(emitiu).toBe(0);
  });
  it("DPS já usada por outro emissor (NFS-e de outro tomador, anterior à nota): não aproveita, renumera e emite", async () => {
    const antiga = nota(1);
    antiga.criadaEm = new Date("2026-11-28T20:00:00Z"); // a NFS-e da fixture é de 10/11
    const consultadas: string[] = [];
    const emitidas: string[] = [];
    const { p, log } = montar({
      fila: [antiga],
      sefin: {
        consultarDps: async (id) => (consultadas.push(id), id === antiga.idDps ? CHAVE : null),
        emitir: async (x) => (emitidas.push(x), { tipo: "autorizada", chaveAcesso: "4".repeat(50), nfseXml: nfse170, alertas: [] }),
      },
    });
    const ctx = p.carregarContexto;
    p.carregarContexto = async (n) => { const c = await ctx(n); return { ...c, dados: { ...c.dados, valores: { ...c.dados.valores, valorServico: "1.00" } } }; };
    const r = await rodarFila(p, 50_000);
    expect(r.map((x) => x.resultado)).toEqual(["renumerada", "autorizada"]);
    expect(log).toContain("renumerar:n1:101");
    expect(log).toContain("auditar:n1:dps_ja_usada");
    expect(consultadas).toEqual([antiga.idDps, montarIdDps("4301602", "11222333000181", "900", 101)]);
    expect(emitidas).toHaveLength(1);
    expect(emitidas[0]).toContain("<nDPS>101</nDPS>");
    expect(r[1]).toMatchObject({ reaproveitada: false });
  });
  it("NFS-e da DPS feita depois da nota mas com outros dados: rejeita sem emitir outra", async () => {
    const n = nota(5, 1);
    n.criadaEm = new Date("2026-11-01T00:00:00Z");
    let emitiu = 0;
    const { p, log } = montar({ fila: [n], sefin: { consultarDps: async () => CHAVE, emitir: async () => { emitiu++; throw new Error("x"); } } });
    const ctx = p.carregarContexto;
    p.carregarContexto = async (x) => { const c = await ctx(x); return { ...c, dados: { ...c.dados, tomador: { ...c.dados.tomador, documento: "11144477735" } } }; };
    const r = await rodarFila(p, 50_000);
    expect(r[0]).toMatchObject({ resultado: "rejeitada", codigo: "DPS_DIVERGENTE" });
    expect(emitiu).toBe(0);
    expect(log.some((l) => l.startsWith("autorizada") || l.startsWith("renumerar"))).toBe(false);
  });
  it("E0014 (DPS já usada) sem a consulta achar a NFS-e antiga: pega o próximo número e emite", async () => {
    const n = nota(1, 0);
    const emitidas: string[] = [];
    const { p, log } = montar({
      fila: [n],
      sefin: {
        consultarDps: async () => null,
        emitir: async (x) => {
          emitidas.push(x);
          return x.includes("<nDPS>1</nDPS>")
            ? { tipo: "rejeitada", codigo: "E0014", mensagem: "A DPS informada já foi utilizada." }
            : { tipo: "autorizada", chaveAcesso: "4".repeat(50), nfseXml: nfse170, alertas: [] };
        },
      },
    });
    const r = await rodarFila(p, 50_000);
    expect(r.map((x) => x.resultado)).toEqual(["renumerada", "autorizada"]);
    expect(log).toContain("renumerar:n1:101");
    expect(log.some((l) => l.startsWith("rejeitada"))).toBe(false);
    expect(emitidas[1]).toContain("<nDPS>101</nDPS>");
  });
  it("E0008 (hora da DPS à frente da Receita): não rejeita, tenta de novo como falha técnica", async () => {
    const { p, log } = montar({ fila: [nota(1, 0)], sefin: { consultarDps: async () => null, emitir: async () => ({ tipo: "rejeitada", codigo: "E0008", mensagem: "data de emissão posterior ao processamento" }) } });
    const r = await rodarFila(p, 50_000);
    expect(r[0]).toMatchObject({ resultado: "nova_tentativa" });
    expect(log.some((l) => l.startsWith("rejeitada"))).toBe(false);
    expect(log.some((l) => l.startsWith("reagendar:n1:E0008"))).toBe(true);
  });
  it("dhEmi sai com 2 minutos de folga, mas nunca antes do início da competência", () => {
    const agora = new Date("2026-11-30T20:56:00Z");
    expect(horaDeEmissao(agora, "2026-11-01").toISOString()).toBe("2026-11-30T20:54:00.000Z");
    // 1º de dezembro, 00:01 em Brasília, competência 12/2026: não volta para novembro
    expect(horaDeEmissao(new Date("2026-12-01T03:01:00Z"), "2026-12-01").toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });
  it("AT-005: falha técnica reagenda; após a 3ª desiste", async () => {
    const falha = { emitir: async () => { throw new ErroTecnicoSefin("HTTP 503"); } };
    const a = montar({ fila: [nota(1, 0)], sefin: falha });
    expect((await rodarFila(a.p, 50_000))[0]).toMatchObject({ resultado: "nova_tentativa" });
    expect(a.log).toContain("reagendar:n1:HTTP 503");
    const b = montar({ fila: [nota(1, 3)], sefin: falha });
    expect((await rodarFila(b.p, 50_000))[0]).toMatchObject({ resultado: "desistiu" });
  });
  it("NT 009: produção sai no leiaute 1.01 a partir de 07/12/2026 e no 1.00 antes", async () => {
    const enviadas: string[] = [];
    const emitir = async (x: string) => (enviadas.push(x), { tipo: "autorizada" as const, chaveAcesso: CHAVE, nfseXml: nfse170, alertas: [] });
    const antes = montar({ fila: [nota(1)], sefin: { emitir } });
    antes.p.ambiente = "producao";
    antes.p.agora = () => new Date("2026-12-07T02:59:00Z");
    await rodarFila(antes.p, 50_000);
    const depois = montar({ fila: [nota(2)], sefin: { emitir } });
    depois.p.ambiente = "producao";
    depois.p.agora = () => new Date("2026-12-07T11:00:00Z");
    await rodarFila(depois.p, 50_000);
    expect(enviadas[0]).toContain('versao="1.00"');
    expect(enviadas[1]).toContain('versao="1.01"');
    expect(enviadas[1]).toContain("<indDest>0</indDest>");
  });
  it("E1235 (falha de esquema) na virada do leiaute: tenta uma vez o outro leiaute, mesma DPS", async () => {
    const enviadas: string[] = [];
    const { p, log } = montar({
      fila: [nota(3)],
      sefin: {
        emitir: async (x) => {
          enviadas.push(x);
          return enviadas.length === 1 ? { tipo: "rejeitada", codigo: "E1235", mensagem: "Falha no esquema XML" } : { tipo: "autorizada", chaveAcesso: CHAVE, nfseXml: nfse170, alertas: [] };
        },
      },
    });
    p.ambiente = "producao";
    p.agora = () => new Date("2026-12-07T11:00:00Z");
    const r = await rodarFila(p, 50_000);
    expect(r[0]).toMatchObject({ resultado: "autorizada" });
    expect(enviadas).toHaveLength(2);
    expect(enviadas[0]).toContain('versao="1.01"');
    expect(enviadas[1]).toContain('versao="1.00"');
    expect(enviadas[1]).toContain("<nDPS>3</nDPS>");
    expect(log.some((l) => l.startsWith("rejeitada"))).toBe(false);
  });
  it("E1235 com NFSE_LEIAUTE forçado: não troca de leiaute, rejeita", async () => {
    let envios = 0;
    const { p } = montar({ fila: [nota(4)], sefin: { emitir: async () => (envios++, { tipo: "rejeitada", codigo: "E1235", mensagem: "Falha no esquema XML" }) } });
    p.ambiente = "producao";
    p.leiaute = "1.01";
    const r = await rodarFila(p, 50_000);
    expect(r[0]).toMatchObject({ resultado: "rejeitada", codigo: "E1235" });
    expect(envios).toBe(1);
  });
  it("AT-006: rejeição por dado marca Rejeitada e não reagenda", async () => {
    const { p, log } = montar({ fila: [nota(1)], sefin: { emitir: async () => ({ tipo: "rejeitada", codigo: "E0312", mensagem: "CPF inválido" }) } });
    const r = await rodarFila(p, 50_000);
    expect(r[0]).toMatchObject({ resultado: "rejeitada", codigo: "E0312" });
    expect(log.some((l) => l.startsWith("reagendar"))).toBe(false);
  });
  it("município inativo rejeita sem abrir o certificado", async () => {
    const { p, log } = montar({ fila: [nota(1)], municipioAtivo: false });
    const r = await rodarFila(p, 50_000);
    expect(r[0]).toMatchObject({ resultado: "rejeitada", codigo: "MUNICIPIO_INATIVO" });
    expect(log.some((l) => l.startsWith("uso_cert"))).toBe(false);
  });
  it("ME sem alíquota do Simples rejeita (CADASTRO) sem abrir o certificado nem enviar (E0712)", async () => {
    const { p, log } = montar({ fila: [nota(1)] });
    const ctx = p.carregarContexto;
    p.carregarContexto = async (n) => { const c = await ctx(n); return { ...c, empresa: { ...c.empresa, aliquotaSimples: null } }; };
    const r = await rodarFila(p, 50_000);
    expect(r[0]).toMatchObject({ resultado: "rejeitada", codigo: "CADASTRO" });
    expect(log.some((l) => l.startsWith("uso_cert"))).toBe(false);
  });
  it("DPS de ME enviada leva pTotTribSN", async () => {
    let enviada = "";
    const { p } = montar({ fila: [nota(1)], sefin: { emitir: async (x) => { enviada = x; return { tipo: "autorizada", chaveAcesso: CHAVE, nfseXml: nfse170, alertas: [] }; } } });
    await rodarFila(p, 50_000);
    expect(enviada).toContain("<pTotTribSN>6.00</pTotTribSN>");
  });
  it("substituição: DPS leva subst e, autorizada, registra o evento na nota antiga", async () => {
    let enviada = "";
    const { p, log } = montar({ fila: [nota(9)], sefin: { emitir: async (x) => { enviada = x; return { tipo: "autorizada", chaveAcesso: CHAVE, nfseXml: nfse170, alertas: [] }; } } });
    const ctx = p.carregarContexto;
    p.carregarContexto = async (n) => ({ ...(await ctx(n)), substitui: { notaId: "velha", chave: "4".repeat(50), codigoMotivo: "99", motivo: "Valor informado errado", pedidoPor: "u1" } });
    await rodarFila(p, 50_000);
    expect(enviada).toContain("<subst><chSubstda>" + "4".repeat(50));
    expect(log).toContain("substituiu:velha->n9");
  });
  it("erro interno devolve a nota para a fila sem gastar tentativa e para o lote", async () => {
    const { p, log } = montar({ fila: [nota(1), nota(2)] });
    p.guardarDocumento = async () => { throw new Error("Storage fora"); };
    const r = await rodarFila(p, 50_000);
    expect(r).toEqual([{ nota: "n1", resultado: "erro_interno", detalhe: "Storage fora" }]);
    expect(log).toContain("devolver:n1");
  });
});
