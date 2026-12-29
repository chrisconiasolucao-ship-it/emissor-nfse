import Decimal from "decimal.js";
import { dinheiro, lerValor } from "@/lib/money";
import { colunaObra, obraDaLinha, type Obra } from "@/lib/nfse/obra";
import { copiarIbsCbs, type EscolhaIbsCbs } from "@/lib/nfse/ibscbs-sugestao";
import { lerNfse } from "@/lib/nfse/nfse-parser";
import { camposFiscaisNota, lerPercentual, percentuaisDaLinha, TRIBUTOS_RETIDOS, type DescontosNota, type PercentuaisRetencao } from "@/lib/nfse/retencoes";
import { semDuplicadas } from "@/lib/notas/importadas";

/**
 * Repetir o mês anterior (AT-020, pedido do José em 30/11/2026): a tela lista as notas da competência
 * anterior (as emitidas aqui e as prestadas importadas do ADN ou de XML, sem as canceladas e substituídas),
 * a pessoa escolhe todas ou só algumas e cada uma vira um rascunho "a conferir" na competência nova.
 * Nada vai para a Receita aqui: emitir é sempre uma ação separada, nota a nota ou em lote.
 *
 * Cada rascunho guarda em documento_origem_id o XML da nota de origem (o autorizado, para as emitidas
 * aqui; o importado, para as do ADN). É assim que a tela sabe quais já foram repetidas no mês novo e
 * não cria a mesma duas vezes.
 */
export type NotaAutorizada = {
  id: string;
  tomadorId: string | null;
  servicoId: string | null;
  codigoTributacaoNacional: string | null;
  codigoNbs: string | null;
  descricao: string;
  codMunicipioPrestacao: string | null;
  valorServico: string;
  issRetido: boolean;
  aliquotaIss: string | null;
  retencoes?: PercentuaisRetencao;
};

export type Rascunho = Omit<NotaAutorizada, "id"> & { competencia: string; origem: "repeticao"; notaModeloId: string };

export function mesAnterior(competencia: string): string {
  const [a, m] = competencia.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(a, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export function competenciaAtual(agora = new Date(), fuso = "America/Sao_Paulo"): string {
  const [a, m] = new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit" }).format(agora).split("-");
  return `${a}-${m}-01`;
}

export function rascunhosDoMes(autorizadas: NotaAutorizada[], competencia: string): Rascunho[] {
  return autorizadas.map(({ id, ...resto }) => ({ ...resto, competencia, origem: "repeticao", notaModeloId: id }));
}

/**
 * Percentual de uma retenção a partir do valor retido e do valor do serviço (o XML importado traz o valor,
 * não o percentual): 6,26 de 417,00 → "1.50". Zero ou vazio → null. Se o resultado não fecha como
 * percentual válido, fica null e a pessoa confere no rascunho.
 */
export function percentualDoValor(retido: string | number | null | undefined, valorServico: string | number): string | null {
  if (retido == null || retido === "") return null;
  try {
    const r = lerValor(retido);
    const v = lerValor(valorServico);
    if (r.lessThanOrEqualTo(0) || v.lessThanOrEqualTo(0)) return null;
    return lerPercentual(r.times(100).dividedBy(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
  } catch {
    return null;
  }
}

export type TomadorXml = { tipoDocumento: "CPF" | "CNPJ"; documento: string; nome: string; email: string | null; endereco: { codMunicipio: string; cep: string; logradouro: string; numero: string; complemento: string | null; bairro: string } | null };

/** Uma nota do mês anterior que pode ser repetida. chave = "n:<id da nota>" ou "d:<id do documento importado>". */
export type Candidata = {
  chave: string;
  origem: "sistema" | "importada";
  numero: string | null;
  tomadorNome: string;
  tomadorDocumento: string | null;
  descricao: string;
  valor: string;
  /** XML da nota de origem, que vai em documento_origem_id do rascunho */
  documentoId: string | null;
  jaRepetida: boolean;
  /** motivo para não poder repetir (ex.: tomador do exterior); null = pode */
  impedimento: string | null;
  // dados do rascunho
  tomadorId: string | null;
  tomadorXml: TomadorXml | null;
  servicoId: string | null;
  codigoTributacaoNacional: string | null;
  codigoNbs: string | null;
  codMunicipioPrestacao: string | null;
  issRetido: boolean;
  aliquotaIss: string | null;
  retencoes: PercentuaisRetencao;
  /** desconto incondicional e condicional da nota de origem, em reais */
  descontos: DescontosNota;
  obra: Obra | null;
  /** IBS/CBS escolhido na nota de origem, quando diferente do cadastro do serviço */
  ibscbs?: Partial<EscolhaIbsCbs>;
};

type Db = { from: (t: string) => any; storage: { from: (b: string) => any } }; // eslint-disable-line @typescript-eslint/no-explicit-any

const SIMULTANEOS = 8;

async function emParalelo<T, R>(itens: T[], f: (x: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(SIMULTANEOS, itens.length) }, async () => {
    while (i < itens.length) {
      const k = i++;
      saida[k] = await f(itens[k]!);
    }
  }));
  return saida;
}

/**
 * Notas da competência anterior à `competencia` (AAAA-MM-01) que podem virar rascunho: autorizadas do
 * sistema e prestadas importadas que não foram canceladas nem substituídas na Receita. A importada que é
 * a mesma nota do sistema (mesmo número) aparece uma vez só. Use o cliente admin: o XML importado é lido
 * do Storage. Quem chama confere antes que a pessoa pode emitir pela empresa.
 */
export async function notasParaRepetir(db: Db, empresaId: string, competencia: string): Promise<Candidata[]> {
  const anterior = mesAnterior(competencia);
  const [sis, imp, numeros, jaFeitas, emp] = await Promise.all([
    db.from("nota")
      .select("*, tomador:tomador(nome, documento)")
      .eq("empresa_id", empresaId).eq("competencia", anterior).eq("situacao", "autorizada").order("criado_em"),
    db.from("nfse_importada")
      .select("id, empresa_id, numero_nfse, outra_parte, outra_parte_documento, valor, storage_path, iss_retido, aliquota, ret_inss, ret_irrf, ret_csll, ret_pis, ret_cofins, situacao, emitida_em")
      .eq("empresa_id", empresaId).eq("papel", "prestada").eq("competencia", anterior).eq("situacao", "autorizada").limit(500),
    db.from("nota").select("empresa_id, numero_nfse").eq("empresa_id", empresaId).not("numero_nfse", "is", null).limit(10000),
    db.from("nota").select("documento_origem_id").eq("empresa_id", empresaId).eq("competencia", competencia).not("documento_origem_id", "is", null).limit(10000),
    db.from("empresa").select("cod_municipio").eq("id", empresaId).single(),
  ]);
  for (const r of [sis, imp, numeros, jaFeitas]) if (r.error) throw new Error(`não leu as notas de ${anterior.slice(0, 7)}: ${r.error.message}`);
  const repetidos = new Set(((jaFeitas.data ?? []) as { documento_origem_id: string }[]).map((n) => n.documento_origem_id));
  const munEmpresa = (emp.data?.cod_municipio as string | null) ?? null;

  const doSistema: Candidata[] = ((sis.data ?? []) as Record<string, unknown>[]).map((n) => {
    const t = n.tomador as { nome: string | null; documento: string | null } | null;
    const documentoId = (n.documento_id as string | null) ?? null;
    return {
      chave: `n:${String(n.id)}`,
      origem: "sistema",
      numero: (n.numero_nfse as string | null) ?? null,
      tomadorNome: t?.nome ?? "—",
      tomadorDocumento: t?.documento ?? null,
      descricao: String(n.descricao ?? ""),
      valor: dinheiro(String(n.valor_servico)),
      documentoId,
      jaRepetida: documentoId != null && repetidos.has(documentoId),
      impedimento: n.tomador_id ? null : "nota sem tomador",
      tomadorId: (n.tomador_id as string | null) ?? null,
      tomadorXml: null,
      servicoId: (n.servico_id as string | null) ?? null,
      codigoTributacaoNacional: (n.codigo_tributacao_nacional as string | null) ?? null,
      codigoNbs: (n.codigo_nbs as string | null) ?? null,
      codMunicipioPrestacao: (n.cod_municipio_prestacao as string | null) ?? munEmpresa,
      issRetido: Boolean(n.iss_retido),
      aliquotaIss: n.aliquota_iss == null ? null : String(n.aliquota_iss),
      retencoes: percentuaisDaLinha(n),
      descontos: { incondicionado: dinheiro(String(n.desconto_incondicionado ?? "0")), condicionado: dinheiro(String(n.desconto_condicionado ?? "0")) },
      obra: obraDaLinha(n.obra),
      ibscbs: copiarIbsCbs(n),
    };
  });

  type Imp = Record<string, unknown> & { id: string; empresa_id: string; numero_nfse: string | null };
  const importadas = semDuplicadas((imp.data ?? []) as Imp[], (numeros.data ?? []) as { empresa_id: string; numero_nfse: string | null }[]);
  const lidas = await emParalelo(importadas, async (d): Promise<Candidata> => {
    const valor = d.valor == null ? "0.00" : dinheiro(String(d.valor));
    const base: Candidata = {
      chave: `d:${d.id}`,
      origem: "importada",
      numero: d.numero_nfse,
      tomadorNome: (d.outra_parte as string | null) ?? "—",
      tomadorDocumento: (d.outra_parte_documento as string | null) ?? null,
      descricao: "",
      valor,
      documentoId: d.id,
      jaRepetida: repetidos.has(d.id),
      impedimento: null,
      tomadorId: null,
      tomadorXml: null,
      servicoId: null,
      codigoTributacaoNacional: null,
      codigoNbs: null,
      codMunicipioPrestacao: munEmpresa,
      issRetido: Boolean(d.iss_retido),
      aliquotaIss: d.iss_retido && d.aliquota != null ? String(d.aliquota) : null,
      retencoes: Object.fromEntries(TRIBUTOS_RETIDOS.map((t) => [t, percentualDoValor(d[`ret_${t}`] as string | null, valor)])),
      descontos: { incondicionado: "0.00", condicionado: "0.00" },
      obra: null,
    };
    try {
      const arq = await db.storage.from("documentos").download(String(d.storage_path));
      if (!arq.data) throw new Error("XML não encontrado");
      const m = lerNfse(await arq.data.text());
      base.descricao = m.servico.descricao;
      base.codigoTributacaoNacional = m.servico.codigoTributacaoNacional || null;
      base.codigoNbs = m.servico.codigoNbs;
      base.obra = m.servico.obra;
      base.codMunicipioPrestacao = m.servico.codMunicipioPrestacao ?? munEmpresa;
      if (base.issRetido && !base.aliquotaIss) base.aliquotaIss = m.aliquotaIss;
      base.descontos = { incondicionado: m.descontoIncondicionado, condicionado: m.descontoCondicionado };
      // com desconto incondicional, as retenções foram calculadas sobre o valor menos o desconto
      if (lerValor(m.descontoIncondicionado).greaterThan(0)) {
        const baseRet = lerValor(valor).minus(lerValor(m.descontoIncondicionado)).toFixed(2);
        base.retencoes = Object.fromEntries(TRIBUTOS_RETIDOS.map((t) => [t, percentualDoValor(d[`ret_${t}`] as string | null, baseRet)]));
      }
      if (!m.tomador || m.tomador.tipoDocumento === "EXTERIOR" || !m.tomador.documento) base.impedimento = "tomador sem CPF/CNPJ (exterior ou não informado)";
      else {
        base.tomadorXml = { ...m.tomador, tipoDocumento: m.tomador.tipoDocumento };
        base.tomadorNome = m.tomador.nome || base.tomadorNome;
        base.tomadorDocumento = m.tomador.documento;
      }
    } catch (e) {
      base.impedimento = `não leu o XML (${e instanceof Error ? e.message : String(e)})`;
    }
    if (!base.impedimento && lerValor(valor).lessThanOrEqualTo(0)) base.impedimento = "nota sem valor";
    return base;
  });

  return [...doSistema, ...lidas];
}

/** Tomador do XML no cadastro da empresa: usa o que já existe (sem mudar nada nele) ou cria um novo. */
async function tomadorDoXml(db: Db, empresaId: string, t: TomadorXml): Promise<string> {
  const ja = await db.from("tomador").select("id").eq("empresa_id", empresaId).eq("tipo_documento", t.tipoDocumento).eq("documento", t.documento).maybeSingle();
  if (ja.data) return String(ja.data.id);
  const novo = await db.from("tomador").insert({
    empresa_id: empresaId, tipo_documento: t.tipoDocumento, documento: t.documento, nome: t.nome, email: t.email,
    cep: t.endereco?.cep ?? null, cod_municipio: t.endereco?.codMunicipio ?? null, logradouro: t.endereco?.logradouro ?? null,
    numero: t.endereco?.numero ?? null, complemento: t.endereco?.complemento ?? null, bairro: t.endereco?.bairro ?? null, origem: "adn",
  }).select("id").single();
  if (novo.error?.code === "23505") {
    const de = await db.from("tomador").select("id").eq("empresa_id", empresaId).eq("tipo_documento", t.tipoDocumento).eq("documento", t.documento).single();
    if (de.data) return String(de.data.id);
  }
  if (novo.error) throw new Error(`tomador ${t.nome}: ${novo.error.message}`);
  return String(novo.data.id);
}

/** Importação 'repeticao' do mês (uma por empresa e competência no banco): cria ou reaproveita. */
async function importacaoDoMes(db: Db, empresaId: string, competencia: string, linhas: number, usuarioId: string): Promise<string> {
  const imp = await db.from("importacao").insert({ empresa_id: empresaId, tipo: "repeticao", competencia, linhas, criado_por: usuarioId }).select("id").single();
  if (!imp.error) return String(imp.data.id);
  if (imp.error.code !== "23505") throw new Error(`não gravou a importação: ${imp.error.message}`);
  const ja = await db.from("importacao").select("id").eq("empresa_id", empresaId).eq("tipo", "repeticao").eq("competencia", competencia).single();
  if (ja.error) throw new Error(`não achou a importação do mês: ${ja.error.message}`);
  return String(ja.data.id);
}

export type ResultadoRepeticao = { criadas: number; jaRepetidas: number; puladas: { nome: string; motivo: string }[] };

/**
 * Cria os rascunhos das notas escolhidas (chaves de notasParaRepetir). Só as que são mesmo do mês
 * anterior desta empresa entram; as já repetidas no mês novo ficam de fora. Nada é emitido.
 */
export async function repetirEscolhidas(db: Db, empresaId: string, competencia: string, chaves: string[], usuarioId: string): Promise<ResultadoRepeticao> {
  const escolhidas = new Set(chaves);
  const todas = (await notasParaRepetir(db, empresaId, competencia)).filter((c) => escolhidas.has(c.chave));
  const r: ResultadoRepeticao = { criadas: 0, jaRepetidas: 0, puladas: [] };
  const fazer = todas.filter((c) => {
    if (c.jaRepetida) { r.jaRepetidas++; return false; }
    if (c.impedimento) { r.puladas.push({ nome: c.tomadorNome, motivo: c.impedimento }); return false; }
    if (!c.codigoTributacaoNacional || !c.descricao) { r.puladas.push({ nome: c.tomadorNome, motivo: "sem código de serviço ou descrição" }); return false; }
    return true;
  });
  if (fazer.length === 0) return r;
  const importacaoId = await importacaoDoMes(db, empresaId, competencia, fazer.length, usuarioId);

  const linhas: Record<string, unknown>[] = [];
  for (const c of fazer) {
    let tomadorId = c.tomadorId;
    try {
      if (!tomadorId && c.tomadorXml) tomadorId = await tomadorDoXml(db, empresaId, c.tomadorXml);
      if (!tomadorId) throw new Error("sem tomador");
      const fiscais = camposFiscaisNota({ valorServico: c.valor, issRetido: c.issRetido, aliquotaIss: c.issRetido ? c.aliquotaIss : null, pct: c.retencoes, descontos: c.descontos });
      linhas.push({
        empresa_id: empresaId,
        situacao: "rascunho",
        origem: "repeticao",
        competencia,
        tomador_id: tomadorId,
        servico_id: c.servicoId,
        codigo_tributacao_nacional: c.codigoTributacaoNacional,
        codigo_nbs: c.codigoNbs,
        descricao: c.descricao,
        cod_municipio_prestacao: c.codMunicipioPrestacao,
        valor_servico: c.valor,
        iss_retido: c.issRetido && Boolean(c.aliquotaIss),
        aliquota_iss: c.issRetido ? c.aliquotaIss : null,
        ...fiscais,
        ...colunaObra(c.codigoTributacaoNacional, c.obra),
        ...c.ibscbs,
        documento_origem_id: c.documentoId,
        importacao_id: importacaoId,
        criado_por: usuarioId,
      });
    } catch (e) {
      r.puladas.push({ nome: c.tomadorNome, motivo: e instanceof Error ? e.message : String(e) });
    }
  }
  if (linhas.length > 0) {
    const { error } = await db.from("nota").insert(linhas);
    if (error) throw new Error(`não criou os rascunhos: ${error.message}`);
    r.criadas = linhas.length;
  }
  return r;
}
