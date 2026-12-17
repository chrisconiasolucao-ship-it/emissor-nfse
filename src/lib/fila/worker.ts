import { CertificadoVencido, SenhaCertificadoInvalida, type CertificadoAberto } from "@/lib/crypto/pfx";
import { gerarDanfse, type NomeMunicipio } from "@/lib/nfse/danfse";
import { ErroCadastroDps, leiauteDaEmpresa, montarDps, outroLeiaute, totalTributos, type DadosDps, type LeiauteDps, type PercentuaisTributos } from "@/lib/nfse/dps-builder";
import { modoIbsCbsDaEmpresa, resolverIbsCbs, type EntradaIbsCbs, type IbsCbsDps, type ModoIbsCbs } from "@/lib/nfse/ibscbs";
import { ErroTecnicoSefin } from "@/lib/nfse/erros-sefin";
import { lerNfse, type ModeloNota } from "@/lib/nfse/nfse-parser";
import { dinheiro } from "@/lib/money";
import { avaliarRegraMunicipio, type SituacaoMunicipio } from "@/lib/nfse/regra-municipio";
import type { ResultadoEmissao } from "@/lib/nfse/sefin-client";
import { assinarXml } from "@/lib/nfse/xml-signer";
import { decidir } from "./retry";

/**
 * Worker de emissão (AT-005 a AT-008, AT-012; Decision 4). Uma nota por vez, até acabar a fila ou o
 * orçamento de tempo. Tudo que fala com banco, Storage e Sefin entra por `Portas`, para o teste
 * unitário e para a rota usarem o mesmo código.
 */
export type NotaNaFila = {
  empresaId: string;
  id: string;
  idDps: string;
  serieDps: string;
  numeroDps: bigint;
  tentativas: number;
  /** quando a nota foi criada no sistema: NFS-e mais antiga que isso não pode ser desta nota */
  criadaEm?: Date;
};

export type ContextoNota = {
  empresa: {
    cnpj: string;
    codMunicipio: string;
    /** 1 = Regime Normal (Lucro Presumido/Real), 2 = MEI, 3 = ME/EPP */
    opSimpNac: 1 | 2 | 3;
    /** empresa.regime (ME, EPP, MEI, LUCRO_PRESUMIDO, LUCRO_REAL) */
    regime?: string | null;
    inscricaoMunicipal?: string | null;
    aliquotaSimples?: string | null;
    regimeIss?: "normal" | "sociedade_profissionais" | null;
    /** Regime Normal: percentuais aproximados de tributos do cadastro */
    pTotTrib?: PercentuaisTributos | null;
  };
  municipio: SituacaoMunicipio | null;
  competencia: string;
  dados: Omit<DadosDps, "ambiente" | "emitidaEm" | "serie" | "numero" | "competencia" | "prestador">;
  /** nota substituída (a NFS-e nova leva o grupo subst; depois de autorizada, registra o evento) */
  substitui?: { notaId: string; chave: string; codigoMotivo: "01" | "02" | "03" | "04" | "05" | "99"; motivo: string; pedidoPor: string } | null;
  /** dados para decidir os códigos de IBS/CBS (só usados quando o modo não é "desligado") */
  ibscbs?: EntradaIbsCbs | null;
};

/** origem: e-CNPJ da empresa, certificado do responsável legal ou do procurador (0027). */
export type CertificadoEmUso = { pfx: Buffer; senha: string; aberto: CertificadoAberto; origem?: "empresa" | "responsavel" | "procurador" };

export type ClienteSefin = {
  consultarDps(idDps: string): Promise<string | null>;
  emitir(dpsAssinada: string): Promise<ResultadoEmissao>;
  baixarNfse(chave: string): Promise<string>;
};

export type Portas = {
  agora(): Date;
  ambiente: "restrita" | "producao";
  /** leiaute da DPS; ausente = padrão do ambiente */
  leiaute?: LeiauteDps;
  retryMinutos: number[];
  /** IBS/CBS do Simples na DPS (NFSE_IBSCBS_SIMPLES); ausente = desligado */
  modoIbsCbs?: ModoIbsCbs;
  pegarProximaNota(): Promise<NotaNaFila | null>;
  carregarContexto(n: NotaNaFila): Promise<ContextoNota>;
  /** Lança SenhaCertificadoInvalida, CertificadoVencido ou SemCertificado. */
  abrirCertificado(empresaId: string): Promise<CertificadoEmUso>;
  /** Cliente da Sefin; leiaute 1.02 na produção vai para o endereço /v2. */
  sefin(cert: CertificadoEmUso, leiaute?: LeiauteDps): ClienteSefin;
  guardarDocumento(n: NotaNaFila, tipo: "xml_autorizado" | "danfse", conteudo: Buffer, contentType: string): Promise<string>;
  reagendar(n: NotaNaFila, erro: string): Promise<string>;
  marcarRejeitada(n: NotaNaFila, codigo: string, motivo: string): Promise<void>;
  marcarAutorizada(n: NotaNaFila, a: { chave: string; numeroNfse: string | null; documentoId: string; danfseDocumentoId: string | null }): Promise<void>;
  pausarEmpresa(empresaId: string, motivo: string): Promise<void>;
  /** Número da DPS já usado por outra NFS-e: dá à nota o próximo número da empresa e devolve à fila. Retorna o id novo. */
  renumerarDps(n: NotaNaFila): Promise<string>;
  devolverParaFila(n: NotaNaFila): Promise<void>;
  registrarUsoCertificado(n: NotaNaFila, cert: CertificadoAberto): Promise<void>;
  auditar(n: NotaNaFila, acao: string, depois: Record<string, unknown>): Promise<void>;
  registrarSubstituicao(n: NotaNaFila, s: NonNullable<ContextoNota["substitui"]>): Promise<void>;
  /** Nome "Município / UF" pelo código IBGE, para o DANFSe. */
  nomeMunicipio?: NomeMunicipio;
  /** Logo da empresa para o DANFSe (null = só a logomarca da NFS-e). */
  logoEmpresa?(empresaId: string): Promise<Uint8Array | null>;
};

export class SemCertificado extends Error {
  constructor(mensagem?: string) {
    super(mensagem ?? "Empresa sem certificado A1 ativo");
  }
}

export type Resultado =
  | { nota: string; resultado: "autorizada"; chave: string; reaproveitada: boolean }
  | { nota: string; resultado: "rejeitada"; codigo: string; motivo: string }
  | { nota: string; resultado: "nova_tentativa" | "desistiu" | "renumerada"; detalhe: string }
  | { nota: string; resultado: "empresa_pausada"; motivo: string }
  | { nota: string; resultado: "erro_interno"; detalhe: string };

export async function processarNota(p: Portas, n: NotaNaFila): Promise<Resultado> {
  const ctx = await p.carregarContexto(n);

  // 1. regra de município: bloqueia sem enviar (AT-002); competência anterior só avisa na tela (AT-003)
  const regra = avaliarRegraMunicipio({ opSimpNac: ctx.empresa.opSimpNac, competencia: ctx.competencia, municipio: ctx.municipio });
  if (!regra.permitido) {
    await p.marcarRejeitada(n, regra.codigo, regra.motivo);
    return { nota: n.id, resultado: "rejeitada", codigo: regra.codigo, motivo: regra.motivo };
  }
  // cadastro incompleto para a DPS (ex.: ME/EPP sem alíquota do Simples): rejeita sem usar o certificado
  let ibscbs: IbsCbsDps | null;
  try {
    // nota de aluguel (99.03): o grupo IBSCBS leva o imóvel, então sai sempre, também no Simples
    const modo = modoIbsCbsDaEmpresa(p.modoIbsCbs, ctx.empresa.opSimpNac);
    ibscbs = resolverIbsCbs(ctx.dados.locacao && modo === "desligado" ? "grupo" : modo, ctx.ibscbs);
    totalTributos({ cnpj: ctx.empresa.cnpj, codMunicipio: ctx.empresa.codMunicipio, opSimpNac: ctx.empresa.opSimpNac, aliquotaSimples: ctx.empresa.aliquotaSimples, pTotTrib: ctx.empresa.pTotTrib });
    if (ctx.empresa.regimeIss === "sociedade_profissionais" && ctx.dados.valores.issRetido) {
      throw new ErroCadastroDps("Empresa com ISS fixo (sociedade de profissionais) não tem ISS retido pelo tomador. Desmarque o ISS retido e emita de novo.");
    }
  } catch (e) {
    if (!(e instanceof ErroCadastroDps)) throw e;
    await p.marcarRejeitada(n, "CADASTRO", e.message);
    return { nota: n.id, resultado: "rejeitada", codigo: "CADASTRO", motivo: e.message };
  }

  // 2. certificado: problema pausa a empresa inteira; a nota volta para a fila (AT-007)
  let cert: CertificadoEmUso;
  try {
    cert = await p.abrirCertificado(n.empresaId);
  } catch (e) {
    if (e instanceof SenhaCertificadoInvalida || e instanceof CertificadoVencido || e instanceof SemCertificado) {
      await p.pausarEmpresa(n.empresaId, e.message);
      await p.devolverParaFila(n);
      return { nota: n.id, resultado: "empresa_pausada", motivo: e.message };
    }
    throw e;
  }
  await p.registrarUsoCertificado(n, cert.aberto); // AT-012/AT-033: sem registro, não assina

  // 3. DPS e assinatura
  // leiaute: NFSE_LEIAUTE força; sem ela, o do ambiente na data (produção 1.01 desde 07/12/2026)
  // nota de aluguel: o grupo do imóvel só existe na 1.02 (produção pelo endereço /v2)
  const leiaute = p.leiaute ?? (ctx.dados.locacao ? "1.02" : leiauteDaEmpresa(p.ambiente, ctx.empresa.opSimpNac, p.agora()));
  const dadosDps = {
    ...ctx.dados,
    ambiente: p.ambiente,
    emitidaEm: horaDeEmissao(p.agora(), ctx.competencia),
    serie: n.serieDps,
    numero: n.numeroDps,
    competencia: ctx.competencia,
    ibscbs,
    substituicao: ctx.substitui ? { chaveSubstituida: ctx.substitui.chave, codigoMotivo: ctx.substitui.codigoMotivo, motivo: ctx.substitui.motivo } : null,
    prestador: {
      cnpj: ctx.empresa.cnpj,
      codMunicipio: ctx.empresa.codMunicipio,
      opSimpNac: ctx.empresa.opSimpNac,
      regime: ctx.empresa.regime ?? null,
      inscricaoMunicipal: ctx.empresa.inscricaoMunicipal,
      aliquotaSimples: ctx.empresa.aliquotaSimples,
      regimeIss: ctx.empresa.regimeIss ?? "normal",
      pTotTrib: ctx.empresa.pTotTrib ?? null,
    },
  };
  const montarAssinada = (l: LeiauteDps) => {
    // v1.00 não tem o grupo IBS/CBS: na volta para 1.00 a nota sai sem ele (a falta ainda não rejeita, 12/2026)
    const { xml, idDps } = montarDps({ ...dadosDps, ibscbs: l === "1.00" ? null : dadosDps.ibscbs, leiaute: l });
    if (idDps !== n.idDps) throw new Error(`id da DPS montado (${idDps}) difere do numerado no banco (${n.idDps})`);
    return assinarXml(xml, "infDPS", cert.aberto.chavePrivadaPem, cert.aberto.certificadoPem);
  };
  const assinada = montarAssinada(leiaute);
  const sefin = p.sefin(cert, leiaute);

  try {
    // 4. Decision 4: antes de enviar, pergunta se a DPS já virou NFS-e. Vale para toda nota, não só
    //    para a nova tentativa: uma nota devolvida por erro interno depois de autorizada (Storage fora,
    //    por exemplo) volta sem gastar tentativa e não pode ser enviada de novo.
    let nfseXml: string | null = null;
    let reaproveitada = false;
    let chave: string | null = await sefin.consultarDps(n.idDps);
    if (chave) {
      nfseXml = await sefin.baixarNfse(chave);
      // O número da DPS pode já ter sido usado por outro emissor (programa antigo, Emissor Nacional):
      // a Sefin devolve a NFS-e daquela DPS, que não é esta nota. Só aproveita se for a mesma nota;
      // senão pega o próximo número e a nota volta para a fila, sem gastar tentativa.
      const achada = lerNfse(nfseXml);
      const diferencas = diferencasDaNota(achada, ctx);
      if (diferencas.length > 0) {
        const emitida = achada.emitidaEm ? new Date(achada.emitidaEm) : null;
        const deOutroEmissor = !!(n.criadaEm && emitida && !Number.isNaN(emitida.getTime()) && emitida < n.criadaEm);
        if (deOutroEmissor) {
          const novo = await p.renumerarDps(n);
          await p.auditar(n, "dps_ja_usada", { id_dps: n.idDps, chave_encontrada: chave, numero_nfse_encontrada: achada.numeroNfse, diferencas, novo_id_dps: novo });
          return { nota: n.id, resultado: "renumerada", detalhe: `DPS ${n.serieDps}/${n.numeroDps} já usada pela NFS-e ${achada.numeroNfse ?? chave}; a nota vai com ${novo}` };
        }
        // NFS-e desta DPS feita depois da nota existir, mas com outros dados: não aproveita nem emite outra
        const motivo = `A Receita já tem a NFS-e nº ${achada.numeroNfse ?? "?"} para esta DPS, com dados diferentes (${diferencas.join(", ")}). Confira no portal da NFS-e antes de emitir de novo.`;
        await p.auditar(n, "dps_divergente", { id_dps: n.idDps, chave_encontrada: chave, diferencas });
        await p.marcarRejeitada(n, "DPS_DIVERGENTE", motivo);
        return { nota: n.id, resultado: "rejeitada", codigo: "DPS_DIVERGENTE", motivo };
      }
      reaproveitada = true;
    }
    if (!chave) {
      let r = await sefin.emitir(assinada);
      const podeSemIbsCbs = !ctx.dados.locacao && (!ibscbs || ctx.empresa.opSimpNac === 1);
      if (r.tipo === "rejeitada" && r.codigo === "E1235" && !p.leiaute && podeSemIbsCbs) {
        // E1235 = falha de esquema: nada foi criado na Receita. Na virada do leiaute (NT 009, 07/12/2026) a
        // produção pode ainda não ter trocado, ou já ter trocado: tenta uma vez o outro leiaute, mesma DPS.
        // Desde 07/12 a Sefin recusa versao 1.01 nos endpoints atuais (aceita 1.00; a 1.02 vai para endpoints
        // novos). Regime Normal: volta para 1.00 sem o grupo IBS/CBS, que a Receita ainda não exige.
        // Simples com IBS/CBS ligado continua parando (o grupo foi pedido de propósito pela chave).
        const outro = outroLeiaute(leiaute);
        await p.auditar(n, "leiaute_alternativo", { id_dps: n.idDps, recusado: leiaute, tentando: outro, mensagem: r.mensagem });
        // o outro leiaute pode morar em outro endereço (produção: 1.02 em /v2, 1.00/1.01 no atual)
        const sefinOutro = p.sefin(cert, outro);
        r = await sefinOutro.emitir(montarAssinada(outro));
      }
      if (r.tipo === "rejeitada" && r.codigo === "E0008") {
        // E0008: a hora da DPS ficou à frente do relógio da Receita (servidores com segundos de diferença).
        // Não é erro de dado: tenta de novo daqui a pouco, como numa falha técnica.
        throw new ErroTecnicoSefin(`E0008: ${r.mensagem}`);
      }
      if (r.tipo === "rejeitada" && r.codigo === "E0014") {
        // DPS já usada (programa antigo, Emissor Nacional) e a consulta não achou: acontece, por exemplo,
        // quando o certificado é de outra pessoa (responsável ou procurador) e a Sefin não devolve a NFS-e
        // antiga na consulta. Pega o próximo número e volta para a fila, sem gastar tentativa.
        const novo = await p.renumerarDps(n);
        await p.auditar(n, "dps_ja_usada", { id_dps: n.idDps, codigo: r.codigo, novo_id_dps: novo });
        return { nota: n.id, resultado: "renumerada", detalhe: `DPS ${n.serieDps}/${n.numeroDps} já usada (E0014); a nota vai com ${novo}` };
      }
      if (r.tipo === "rejeitada") {
        await p.marcarRejeitada(n, r.codigo, r.mensagem); // AT-006: sem nova tentativa
        return { nota: n.id, resultado: "rejeitada", codigo: r.codigo, motivo: r.mensagem };
      }
      chave = r.chaveAcesso;
      nfseXml = r.nfseXml;
    }

    // 5. autorizada: guarda XML e DANFSe. O DANFSe é gerado aqui a partir do XML (NT 008; a API oficial foi
    //    suspensa em 03/08/2026). Se falhar, a nota segue autorizada e o worker de DANFSe gera depois.
    const xmlDoc = await p.guardarDocumento(n, "xml_autorizado", Buffer.from(nfseXml!, "utf8"), "application/xml");
    let danfseDoc: string | null = null;
    try {
      danfseDoc = await p.guardarDocumento(n, "danfse", await gerarDanfse(nfseXml!, { nomeMunicipio: p.nomeMunicipio, logoEmpresa: await p.logoEmpresa?.(n.empresaId) }), "application/pdf");
    } catch {
      danfseDoc = null;
    }
    let numeroNfse: string | null = null;
    try {
      numeroNfse = lerNfse(nfseXml!).numeroNfse;
    } catch {
      numeroNfse = null;
    }
    await p.marcarAutorizada(n, { chave, numeroNfse, documentoId: xmlDoc, danfseDocumentoId: danfseDoc });
    await p.auditar(n, "nota_autorizada", { chave_acesso: chave, numero_nfse: numeroNfse, reaproveitada });
    // a Sefin já marcou a antiga como substituída ao autorizar a nova; aqui o sistema acompanha (AT-015)
    if (ctx.substitui) await p.registrarSubstituicao(n, ctx.substitui);
    return { nota: n.id, resultado: "autorizada", chave, reaproveitada };
  } catch (e) {
    if (!(e instanceof ErroTecnicoSefin)) throw e;
    // 6. falha técnica: 5/15/60 min, depois Rejeitada "Receita indisponível" (AT-005)
    const d = decidir(n.tentativas, p.retryMinutos, p.agora(), e.detalhe);
    await p.reagendar(n, e.detalhe);
    return { nota: n.id, resultado: d.acao === "reagendar" ? "nova_tentativa" : "desistiu", detalhe: e.detalhe };
  }
}

/**
 * Confere se a NFS-e que a Sefin devolveu para o id da DPS é desta nota (mesmo prestador, tomador,
 * valor e competência). Devolve a lista do que difere; vazia = é a mesma nota.
 */
export function diferencasDaNota(m: ModeloNota, ctx: ContextoNota): string[] {
  const d: string[] = [];
  if (m.prestadorCnpj !== ctx.empresa.cnpj) d.push(`prestador ${m.prestadorCnpj ?? "?"}`);
  if ((m.tomador?.documento ?? "") !== ctx.dados.tomador.documento) d.push(`tomador ${m.tomador?.documento ?? "?"}`);
  if (m.valorServico !== dinheiro(ctx.dados.valores.valorServico)) d.push(`valor ${m.valorServico}`);
  if (m.competencia !== `${ctx.competencia.slice(0, 7)}-01`) d.push(`competência ${m.competencia ?? "?"}`);
  return d;
}

/** Folga contra relógio adiantado: a Sefin recusa (E0008) DPS com hora posterior ao processamento. */
export const FOLGA_DH_EMI_MS = 2 * 60_000;

/**
 * Hora que vai no dhEmi: agora menos a folga, mas nunca antes do 1º dia da competência (00:00 de Brasília),
 * porque a competência não pode ser posterior à data de emissão.
 */
export function horaDeEmissao(agora: Date, competencia: string): Date {
  const inicio = new Date(`${competencia.slice(0, 7)}-01T00:00:00-03:00`);
  const comFolga = new Date(agora.getTime() - FOLGA_DH_EMI_MS);
  if (Number.isNaN(inicio.getTime()) || agora.getTime() < inicio.getTime()) return comFolga;
  return comFolga.getTime() < inicio.getTime() ? inicio : comFolga;
}

/** Uma nota por vez até a fila esvaziar ou o orçamento acabar (AT-008). */
export async function rodarFila(p: Portas, orcamentoMs: number, mediaPorNotaMs = 8_000): Promise<Resultado[]> {
  const inicio = p.agora().getTime();
  const resultados: Resultado[] = [];
  while (p.agora().getTime() - inicio + mediaPorNotaMs <= orcamentoMs) {
    const n = await p.pegarProximaNota();
    if (!n) break;
    try {
      resultados.push(await processarNota(p, n));
    } catch (e) {
      // erro nosso (banco, Storage, código): a nota volta para a fila sem gastar tentativa
      await p.devolverParaFila(n).catch(() => undefined);
      resultados.push({ nota: n.id, resultado: "erro_interno", detalhe: e instanceof Error ? e.message : String(e) });
      break;
    }
  }
  return resultados;
}
