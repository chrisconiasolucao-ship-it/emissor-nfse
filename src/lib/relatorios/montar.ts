import { rotuloRegime } from "@/lib/empresa/regime";
import "server-only";
import { eEscritorio, type Perfil } from "@/lib/auth/permissoes";
import { diasParaVencer } from "@/lib/crypto/pfx";
import type { EmpresaAtual } from "@/lib/empresa-atual";
import { codigoServico, documento } from "@/lib/formato";
import { competenciaAtual } from "@/lib/importacao/repetir-mes";
import { lerValor, somar } from "@/lib/money";
import { semDuplicadas } from "@/lib/notas/importadas";
import { COLUNAS_IMPORTADA_REL, type Importada } from "./importadas-rel";
import type { supabaseServidor } from "@/lib/supabase/server";
import {
  AVISO_LIMITE, COMPETENCIA, LIMITE_ANUAL, dataBR, faturamentoMensal, intervalo, issPorMunicipio, issRetido,
  mesAno, mesCurto, mesLongo, percentualLimite, periodo, rotuloPeriodo, somarMeses, total,
} from "./calculos";
import type { Celula, ChaveRelatorio, Filtros, Relatorio, Selo } from "./tipos";

type Db = Awaited<ReturnType<typeof supabaseServidor>>;
type Opcao = { id: string; nome: string };

/** O que a tela de filtros precisa além do relatório: listas para os selects e os filtros já resolvidos. */
export type Montado = {
  relatorio: Relatorio;
  filtros: Required<Pick<Filtros, "de" | "ate" | "ano" | "competencia">> & Filtros;
  empresaId: string | null;
  empresas: Opcao[];
  tomadores: Opcao[];
  servicos: Opcao[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROTULO: Record<string, string> = { rascunho: "Rascunho", na_fila: "Na fila", enviando: "Enviando", autorizada: "Autorizada", rejeitada: "Rejeitada", cancelada: "Cancelada", substituida: "Substituída" };
export const SITUACOES: [string, string][] = [["", "Todas (autorizadas, importadas, canceladas e substituídas)"], ["autorizada", "Autorizadas e importadas"], ["importada", "Só importadas (ADN/XML)"], ["cancelada", "Só canceladas"], ["substituida", "Só substituídas"], ["rejeitada", "Só rejeitadas"], ["na_fila", "Na fila"]];
export const TIPOS_OCORRENCIA: [string, string][] = [["", "Todas"], ["cancelada", "Canceladas"], ["substituida", "Substituídas"], ["rejeitada", "Rejeitadas"]];

/** PostgREST devolve no máximo 1000 linhas por vez: lê em páginas até acabar (limite de segurança 50 mil). */
async function todas<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; de < 50_000; de += 1000) {
    const { data, error } = await consulta(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const um = <T,>(x: unknown): T | null => (Array.isArray(x) ? (x[0] ?? null) : (x ?? null)) as T | null;
const numeroNota = (n: { numero_nfse: string | null; serie_dps?: string | null; numero_dps?: number | null }) =>
  n.numero_nfse ?? (n.numero_dps ? `DPS ${n.serie_dps ?? ""}-${n.numero_dps}` : "—");

export async function montarRelatorio(chave: ChaveRelatorio, db: Db, perfil: Perfil, aberta: EmpresaAtual | null, busca: Filtros): Promise<Montado> {
  const escritorio = eEscritorio(perfil);
  const hoje = competenciaAtual().slice(0, 7);
  const comp = (s: string | undefined, padrao: string) => (s && COMPETENCIA.test(s) ? s : padrao);
  const f = {
    ...busca,
    de: comp(busca.de, hoje),
    ate: comp(busca.ate, hoje),
    ano: busca.ano && /^\d{4}$/.test(busca.ano) ? busca.ano : hoje.slice(0, 4),
    competencia: comp(busca.competencia, hoje),
  };
  if (f.de > f.ate) [f.de, f.ate] = [f.ate, f.de];
  if (intervalo(f.de, f.ate).length >= 60) f.de = somarMeses(f.ate, -59);

  // Escopo: cliente vê só a própria empresa; escritório usa a escolhida no filtro, senão a aberta, senão todas.
  let empresaId: string | null;
  if (!escritorio) empresaId = perfil.empresaId;
  else if (busca.empresa === "todas") empresaId = null;
  else if (busca.empresa && UUID.test(busca.empresa)) empresaId = busca.empresa;
  else empresaId = aberta?.id ?? null;

  const { data: listaEmpresas } = await db.from("empresa").select("id, razao_social, cnpj, regime").eq("ativa", true).order("razao_social");
  const empresas = (listaEmpresas ?? []) as { id: string; razao_social: string; cnpj: string; regime: string }[];
  const empresa = empresaId ? empresas.find((e) => e.id === empresaId) ?? null : null;
  const nomeEscopo = empresa ? `${empresa.razao_social} · CNPJ ${documento(empresa.cnpj)}` : empresaId ? "Empresa" : "Todas as empresas";

  let tomadores: Opcao[] = [];
  let servicos: Opcao[] = [];
  if (chave === "notas" && empresaId) {
    const [t, s] = await Promise.all([
      db.from("tomador").select("id, nome, documento").eq("empresa_id", empresaId).order("nome").limit(2000),
      db.from("servico").select("id, nome, descricao, codigo_tributacao_nacional").eq("empresa_id", empresaId).order("descricao").limit(2000),
    ]);
    tomadores = (t.data ?? []).map((x) => ({ id: x.id, nome: `${x.nome} · ${documento(x.documento)}` }));
    servicos = (s.data ?? []).map((x) => ({ id: x.id, nome: `${codigoServico(x.codigo_tributacao_nacional)} · ${x.nome ?? x.descricao}` }));
  }

  const base = { filtros: f, empresaId, empresas: empresas.map((e) => ({ id: e.id, nome: e.razao_social })), tomadores, servicos };
  const varias = !empresaId;
  const ini = `${f.de}-01`;
  const fim = `${f.ate}-01`;

  /**
   * NFS-e prestadas que vieram do ADN ou de XML enviado (visão nfse_importada, papel prestada): também são
   * faturamento da empresa. Sai a que já existe como nota deste sistema (mesma empresa e número), como no painel.
   * A situação vem dos eventos do ADN (cancelada/substituída); os tributos, do XML (SQL 0028).
   */
  const importadasPrestadas = async (de: string, ateInclusive: string): Promise<Importada[]> => {
    const [docs, numeros] = await Promise.all([
      todas<Importada>((a, b) => {
        let q = db.from("nfse_importada").select(COLUNAS_IMPORTADA_REL)
          .eq("papel", "prestada").gte("competencia", de).lt("competencia", `${somarMeses(ateInclusive.slice(0, 7), 1)}-01`)
          .order("competencia").order("criado_em").order("id").range(a, b);
        if (empresaId) q = q.eq("empresa_id", empresaId);
        return q;
      }),
      todas<{ empresa_id: string; numero_nfse: string | null }>((a, b) => {
        let q = db.from("nota").select("empresa_id, numero_nfse").not("numero_nfse", "is", null).order("empresa_id").order("id").range(a, b);
        if (empresaId) q = q.eq("empresa_id", empresaId);
        return q;
      }),
    ]);
    return semDuplicadas(docs, numeros);
  };
  const nomeEmpresa = (id: string) => empresas.find((e) => e.id === id)?.razao_social ?? "—";

  /** Chaves de NFS-e canceladas ou substituídas na Receita (eventos do ADN): pega também nota daqui cancelada no portal. */
  const foraNaReceita = async (): Promise<Map<string, "cancelada" | "substituida">> => {
    const evs = await todas<{ chave_nfse: string; efeito: "cancelada" | "substituida" }>((a, b) => {
      let q = db.from("nfse_evento_adn").select("chave_nfse, efeito").neq("efeito", "nenhum").order("id").range(a, b);
      if (empresaId) q = q.eq("empresa_id", empresaId);
      return q;
    });
    const m = new Map<string, "cancelada" | "substituida">();
    for (const e of evs) if (m.get(e.chave_nfse) !== "cancelada") m.set(e.chave_nfse, e.efeito);
    return m;
  };
  /** Situação efetiva de uma nota deste sistema: autorizada que foi cancelada no portal da Receita conta como cancelada. */
  const situacaoEfetiva = (n: { situacao: string; chave_acesso?: string | null }, fora: Map<string, string>) =>
    n.situacao === "autorizada" && n.chave_acesso && fora.has(n.chave_acesso) ? fora.get(n.chave_acesso)! : n.situacao;

  /** ISS (vISSQN), CBS e IBS lidos do XML autorizado das notas deste sistema, por documento. */
  type DoXml = { valor_iss: string | number | null; valor_cbs?: string | number | null; valor_ibs?: string | number | null };
  const valoresDoXml = async (ids: string[]): Promise<Map<string, DoXml>> => {
    const m = new Map<string, DoXml>();
    for (let k = 0; k < ids.length; k += 150) {
      const { data, error } = await db.from("nfse_valores").select("documento_id, valor_iss, valor_cbs, valor_ibs").in("documento_id", ids.slice(k, k + 150));
      if (error) throw new Error(error.message);
      for (const v of data ?? []) m.set(v.documento_id, v);
    }
    return m;
  };

  /* ---------------------------------------------------------------- 1. Notas emitidas */
  if (chave === "notas") {
    const pedidas = f.situacao && ROTULO[f.situacao] ? [f.situacao] : ["autorizada", "cancelada", "substituida"];
    // autorizada aqui pode ter sido cancelada no portal: lê autorizadas também quando o filtro é cancelada/substituída
    const situacoes = [...new Set([...pedidas, ...(pedidas.some((x) => x === "cancelada" || x === "substituida") ? ["autorizada"] : [])])];
    const [lidas, fora] = await Promise.all([
      todas((a, b) => {
        let q = db.from("nota")
          .select("id, empresa_id, situacao, competencia, valor_servico, iss_retido, aliquota_iss, valor_iss, valor_ret_inss, valor_ret_irrf, valor_ret_csll, valor_ret_pis, valor_ret_cofins, codigo_tributacao_nacional, numero_nfse, serie_dps, numero_dps, chave_acesso, documento_id, autorizada_em, criado_em, tomador:tomador(nome, documento)")
          .gte("competencia", ini).lte("competencia", fim).in("situacao", situacoes)
          .order("competencia").order("autorizada_em", { nullsFirst: false }).order("criado_em").order("id").range(a, b);
        if (empresaId) q = q.eq("empresa_id", empresaId);
        if (f.tomador && UUID.test(f.tomador)) q = q.eq("tomador_id", f.tomador);
        if (f.servico && UUID.test(f.servico)) q = q.eq("servico_id", f.servico);
        return q;
      }),
      foraNaReceita(),
    ]);
    const notas = lidas.map((n) => ({ ...n, situacao: situacaoEfetiva(n, fora) })).filter((n) => pedidas.includes(n.situacao));
    const xmlDe = await valoresDoXml(notas.filter((n) => n.documento_id).map((n) => n.documento_id as string));
    // importadas entram junto, salvo quando o filtro é de tomador, serviço ou rejeitada/na fila
    const comImportadas = (!f.situacao || ["autorizada", "importada", "cancelada", "substituida"].includes(f.situacao)) && !f.tomador && !f.servico;
    const todasImportadas = comImportadas ? await importadasPrestadas(ini, fim) : [];
    const situacaoImportada = (d: Importada) => d.situacao ?? "autorizada";
    const importadas = todasImportadas.filter((d) => {
      const s = situacaoImportada(d);
      if (!f.situacao) return true;
      if (f.situacao === "autorizada" || f.situacao === "importada") return s === "autorizada";
      return s === f.situacao;
    });
    const soImportadas = f.situacao === "importada";
    const doSistema = soImportadas ? [] : notas;

    type Linha = { valor: string | null; iss: string | null; retido: boolean; federal: string | null; ibscbs: string | null; valida: boolean; situacao: string };
    /** CBS + IBS apurados na NFS-e; null quando a nota não traz o grupo IBS/CBS */
    const somaIbsCbs = (cbs: unknown, ibs: unknown): string | null =>
      cbs == null && ibs == null ? null : total([cbs == null ? null : String(cbs), ibs == null ? null : String(ibs)]);
    const FED = ["valor_ret_inss", "valor_ret_irrf", "valor_ret_csll", "valor_ret_pis", "valor_ret_cofins"] as const;
    const resumoSistema = (n: (typeof notas)[number]): Linha => {
      const xml = n.documento_id ? xmlDe.get(n.documento_id) : undefined;
      const doXml = xml?.valor_iss;
      const issNota = doXml != null ? String(doXml) : n.iss_retido ? (n.valor_iss != null ? String(n.valor_iss) : issRetido(n)) : null;
      const fed = total(FED.map((k) => (n[k] == null ? null : String(n[k]))));
      return { valor: n.valor_servico == null ? null : String(n.valor_servico), iss: issNota, retido: Boolean(n.iss_retido), federal: lerValor(fed).greaterThan(0) ? fed : null, ibscbs: somaIbsCbs(xml?.valor_cbs, xml?.valor_ibs), valida: n.situacao === "autorizada", situacao: n.situacao };
    };
    const resumoImportada = (d: Importada): Linha => {
      const fed = total([d.ret_inss, d.ret_irrf, d.ret_csll, d.ret_pis, d.ret_cofins]);
      return { valor: d.valor == null ? null : String(d.valor), iss: d.valor_iss == null ? null : String(d.valor_iss), retido: Boolean(d.iss_retido), federal: lerValor(fed).greaterThan(0) ? fed : null, ibscbs: somaIbsCbs(d.valor_cbs, d.valor_ibs), valida: situacaoImportada(d) === "autorizada", situacao: situacaoImportada(d) };
    };
    const simNao = (l: Linha, lida = true) => (!lida ? "—" : l.retido ? "Sim" : "Não");
    const linhas: Celula[][] = [];
    const resumos: Linha[] = [];
    for (const n of doSistema) {
      const t = um<{ nome: string; documento: string }>(n.tomador);
      const r = resumoSistema(n);
      resumos.push(r);
      const foraAqui = n.situacao !== "autorizada" && lidas.find((x) => x.id === n.id)?.situacao === "autorizada";
      linhas.push([
        { texto: numeroNota(n), href: `/notas/${n.id}` },
        dataBR(n.autorizada_em ?? n.criado_em),
        mesAno(n.competencia),
        ...(varias ? [nomeEmpresa(n.empresa_id)] : []),
        t?.nome ?? "—",
        documento(t?.documento),
        codigoServico(n.codigo_tributacao_nacional),
        r.valor, r.iss, simNao(r), r.federal, r.ibscbs,
        { selo: n.situacao, texto: `${ROTULO[n.situacao] ?? n.situacao}${foraAqui ? " na Receita" : ""}` },
      ]);
    }
    for (const d of importadas) {
      const r = resumoImportada(d);
      resumos.push(r);
      const s = r.situacao;
      linhas.push([
        d.numero_nfse ?? "—", dataBR(d.emitida_em), mesAno(d.competencia),
        ...(varias ? [nomeEmpresa(d.empresa_id)] : []),
        d.outra_parte ?? "—", documento(d.outra_parte_documento), "—",
        r.valor, r.iss, simNao(r, d.lida !== false), r.federal, r.ibscbs,
        s === "autorizada" ? { selo: "autorizada", texto: "Importada (ADN/XML)" } : { selo: s, texto: `${ROTULO[s] ?? s} (importada)` },
      ]);
    }
    const colunas = [
      { rotulo: "Nº NFS-e" }, { rotulo: "Emissão" }, { rotulo: "Compet." },
      ...(varias ? [{ rotulo: "Empresa", largura: 1.4 }] : []),
      { rotulo: "Tomador", largura: 1.6 }, { rotulo: "CPF/CNPJ" }, { rotulo: "Serviço" },
      { rotulo: "Valor", tipo: "valor" as const }, { rotulo: "ISS", tipo: "valor" as const }, { rotulo: "ISS retido?" },
      { rotulo: "Retenções federais", tipo: "valor" as const }, { rotulo: "IBS/CBS", tipo: "valor" as const }, { rotulo: "Situação", tipo: "selo" as const, foraDoPdf: true },
    ];
    const validas = resumos.filter((r) => r.valida);
    const foraDoTotal = resumos.filter((r) => r.situacao === "cancelada" || r.situacao === "substituida");
    const totalValor = total(validas.map((r) => r.valor));
    const totalIss = total(validas.map((r) => r.iss));
    const issRetidoTotal = total(validas.filter((r) => r.retido).map((r) => r.iss));
    const comRetencao = validas.filter((r) => r.federal);
    const totalFederal = total(comRetencao.map((r) => r.federal));
    const comIbsCbs = validas.filter((r) => r.ibscbs);
    const totalIbsCbs = total(comIbsCbs.map((r) => r.ibscbs));
    const valorFora = total(foraDoTotal.map((r) => r.valor));
    const canceladas = foraDoTotal.filter((r) => r.situacao === "cancelada").length;
    const substituidas = foraDoTotal.length - canceladas;
    const qtd = validas.length;
    const semImpostos = importadas.filter((d) => d.lida === false).length;
    const vazios = colunas.length - 7;
    const observacoes = [
      "Canceladas e substituídas (aqui ou no portal da Receita) aparecem na lista mas não entram nos totais.",
      "Importadas são NFS-e prestadas trazidas do ADN ou de XML (emitidas fora deste sistema); entram no total, sem repetir as que já são notas daqui.",
      "ISS é o valor apurado na NFS-e. Sem retenção, o ISS do Simples é pago no DAS; com retenção (Sim), quem recolhe é o tomador.",
    ];
    if (comIbsCbs.length) observacoes.push("IBS/CBS é a soma da CBS e do IBS apurados pela Receita na NFS-e. Em 2026 é teste (CBS 0,9% e IBS 0,1%), sem recolhimento para quem informa na nota.");
    if (semImpostos) observacoes.push(`${semImpostos} ${semImpostos === 1 ? "nota importada ainda está" : "notas importadas ainda estão"} sem os impostos lidos do XML. Use Importar → Buscar notas na Receita para completar.`);
    return {
      ...base,
      relatorio: {
        titulo: "Notas emitidas",
        subtitulo: `${nomeEscopo} · competência ${periodo(f.de, f.ate)}`,
        colunas,
        linhas,
        total: [`Total sem canceladas (${qtd} ${qtd === 1 ? "nota" : "notas"})`, ...Array<Celula>(vazios).fill(null), totalValor, totalIss, null, totalFederal, comIbsCbs.length ? totalIbsCbs : null, null],
        destaques: [
          { rotulo: "Notas no período", valor: String(qtd), sub: "autorizadas e importadas, sem canceladas" },
          { rotulo: "Valor total", valor: `R$ ${valorCurto(totalValor)}` },
          { rotulo: "ISS", valor: `R$ ${valorCurto(totalIss)}`, sub: lerValor(issRetidoTotal).greaterThan(0) ? `R$ ${valorCurto(issRetidoTotal)} retido pelos tomadores` : "nenhum retido" },
          { rotulo: "Retenções federais", valor: `R$ ${valorCurto(totalFederal)}`, sub: `em ${comRetencao.length} ${comRetencao.length === 1 ? "nota" : "notas"}` },
          ...(comIbsCbs.length ? [{ rotulo: "IBS/CBS", valor: `R$ ${valorCurto(totalIbsCbs)}`, sub: `em ${comIbsCbs.length} ${comIbsCbs.length === 1 ? "nota" : "notas"}` }] : []),
          { rotulo: "Canceladas", valor: String(foraDoTotal.length), sub: foraDoTotal.length ? `R$ ${valorCurto(valorFora)} fora do total${substituidas ? ` · ${substituidas} substituída${substituidas > 1 ? "s" : ""}` : ""}` : undefined },
        ],
        observacoes,
        vazio: "Nenhuma nota neste período com estes filtros.",
      },
    };
  }

  /* ---------------------------------------------------------------- 2. Faturamento mensal */
  if (chave === "faturamento") {
    // Período por competência (ex.: 11/2025 a 11/2026). Sem período na URL: o ano escolhido (até o mês atual, se for o corrente).
    const temPeriodo = Boolean((busca.de && COMPETENCIA.test(busca.de)) || (busca.ate && COMPETENCIA.test(busca.ate)));
    if (!temPeriodo) {
      f.de = `${f.ano}-01`;
      f.ate = f.ano === hoje.slice(0, 4) ? hoje : `${f.ano}-12`;
    }
    f.ano = f.ate.slice(0, 4);
    const competencias = intervalo(f.de, f.ate);
    const desde = `${somarMeses(f.de, -12)}-01`;
    const ateDia = `${f.ate}-01`;
    const notas = await todas((a, b) => {
      let q = db.from("nota").select("competencia, valor_servico, iss_retido, aliquota_iss, chave_acesso")
        .eq("situacao", "autorizada").gte("competencia", desde).lte("competencia", ateDia)
        .order("competencia").range(a, b);
      if (empresaId) q = q.eq("empresa_id", empresaId);
      return q;
    });
    const fora = await foraNaReceita();
    const importadas = (await importadasPrestadas(desde, ateDia)).filter((d) => (d.situacao ?? "autorizada") === "autorizada");
    const validas = notas.filter((n) => situacaoEfetiva({ situacao: "autorizada", chave_acesso: n.chave_acesso }, fora) === "autorizada");
    const todasNotas = [...validas, ...importadas.map((d) => ({ competencia: d.competencia, valor_servico: d.valor, iss_retido: d.iss_retido, aliquota_iss: d.aliquota }))];
    const meses = faturamentoMensal(todasNotas, competencias);
    const doPeriodo = meses.at(-1)!.acumuladoAno;
    const media = lerValor(doPeriodo).div(meses.length).toDecimalPlaces(2).toFixed(2);
    const rbtFinal = meses.at(-1)!.rbt12;
    // o limite do Simples é por ano civil: usa o acumulado do ano do último mês do período, até ele
    const anoFim = f.ate.slice(0, 4);
    const doAnoFim = faturamentoMensal(todasNotas, intervalo(`${anoFim}-01`, f.ate)).at(-1)!.acumuladoAno;
    const pct = empresa ? percentualLimite(doAnoFim, empresa.regime) : null;
    const periodoTxt = rotuloPeriodo(f.de, f.ate);
    const destaques = [
      { rotulo: `Faturado no período`, valor: `R$ ${valorCurto(doPeriodo)}`, sub: periodoTxt },
      { rotulo: `RBT12 de ${mesLongo(f.ate)}/${anoFim}`, valor: `R$ ${valorCurto(rbtFinal)}`, sub: "12 meses anteriores" },
      { rotulo: "Média mensal", valor: `R$ ${valorCurto(media)}`, sub: `${meses.length} ${meses.length === 1 ? "mês" : "meses"}` },
      { rotulo: `Acumulado de ${anoFim}`, valor: `R$ ${valorCurto(doAnoFim)}`, sub: pct == null ? `até ${mesLongo(f.ate)}` : `${pct.toLocaleString("pt-BR")}% do limite ${empresa!.regime} (R$ ${valorCurto(LIMITE_ANUAL[empresa!.regime]!)})` },
    ];
    const observacoes = ["Soma as notas autorizadas deste sistema e as prestadas importadas do ADN ou de XML (sem repetir), pela competência. Canceladas e substituídas (aqui ou no portal da Receita) não entram.", "RBT12: receita dos 12 meses anteriores ao mês, como no PGDAS-D."];
    if (pct != null && pct >= AVISO_LIMITE * 100) observacoes.unshift(`Atenção: o faturamento de ${anoFim} já está em ${pct.toLocaleString("pt-BR")}% do limite do ${empresa!.regime}.`);
    return {
      ...base,
      relatorio: {
        titulo: "Faturamento mensal",
        subtitulo: `${nomeEscopo} · ${periodoTxt}`,
        colunas: [{ rotulo: "Mês" }, { rotulo: "Notas", tipo: "inteiro" }, { rotulo: "Faturado", tipo: "valor" }, { rotulo: "ISS retido", tipo: "valor" }, { rotulo: "Acumulado no período", tipo: "valor" }, { rotulo: "RBT12", tipo: "valor" }],
        linhas: meses.map((m) => [`${mesLongo(m.competencia)}/${m.competencia.slice(0, 4)}`, m.notas, m.valor, m.issRetido, m.acumuladoAno, m.rbt12]),
        total: [`Total do período`, meses.reduce((s, m) => s + m.notas, 0), doPeriodo, total(meses.map((m) => m.issRetido)), null, null],
        destaques,
        grafico: meses.map((m) => ({ rotulo: meses.length > 12 ? `${mesCurto(m.competencia)}/${m.competencia.slice(2, 4)}` : mesCurto(m.competencia), valor: m.valor })),
        observacoes,
        vazio: "Nenhuma nota autorizada neste período.",
      },
    };
  }

  /* ---------------------------------------------------------------- 3. ISS e retenções */
  if (chave === "iss") {
    const notasSistema = await todas((a, b) => {
      let q = db.from("nota").select("competencia, valor_servico, iss_retido, aliquota_iss, cod_municipio_prestacao, valor_ret_inss, valor_ret_irrf, valor_ret_csll, valor_ret_pis, valor_ret_cofins, chave_acesso")
        .eq("situacao", "autorizada").gte("competencia", ini).lte("competencia", fim).order("competencia").order("id").range(a, b);
      if (empresaId) q = q.eq("empresa_id", empresaId);
      return q;
    });
    const fora = await foraNaReceita();
    // importadas com os tributos já lidos do XML entram junto (SQL 0028)
    const validasImp = (await importadasPrestadas(ini, fim)).filter((d) => (d.situacao ?? "autorizada") === "autorizada");
    const importadasIss = validasImp.filter((d) => d.lida);
    const notas = [
      ...notasSistema.filter((n) => situacaoEfetiva({ situacao: "autorizada", chave_acesso: n.chave_acesso }, fora) === "autorizada"),
      ...importadasIss.map((d) => ({
        competencia: d.competencia, valor_servico: d.valor, iss_retido: d.iss_retido, aliquota_iss: d.aliquota, cod_municipio_prestacao: d.cod_municipio,
        valor_ret_inss: d.ret_inss, valor_ret_irrf: d.ret_irrf, valor_ret_csll: d.ret_csll, valor_ret_pis: d.ret_pis, valor_ret_cofins: d.ret_cofins, chave_acesso: null,
      })),
    ];
    const semLer = validasImp.length - importadasIss.length;
    const grupos = issPorMunicipio(notas);
    const codigos = grupos.map((g) => g.codigo).filter(Boolean);
    const { data: municipios } = codigos.length ? await db.from("municipio_situacao").select("cod_ibge, nome, uf").in("cod_ibge", codigos) : { data: [] };
    const nome = new Map((municipios ?? []).map((m) => [m.cod_ibge, `${m.nome}/${m.uf}`]));
    const comRet = total(grupos.map((g) => g.comRetencao));
    // Retenções federais (SQL 0018): soma por município e por tributo.
    const FEDERAIS = [["valor_ret_inss", "INSS"], ["valor_ret_irrf", "IRRF"], ["valor_ret_csll", "CSLL"], ["valor_ret_pis", "PIS"], ["valor_ret_cofins", "COFINS"]] as const;
    const federalDe = (n: Record<string, unknown>) => total(FEDERAIS.map(([k]) => (n[k] == null ? null : String(n[k]))));
    const federalPorMunicipio = new Map<string, string>();
    for (const n of notas) {
      const cod = n.cod_municipio_prestacao ?? "";
      federalPorMunicipio.set(cod, total([federalPorMunicipio.get(cod) ?? "0", federalDe(n)]));
    }
    const porTributo = FEDERAIS.map(([k, rot]) => [rot, total(notas.map((n) => (n[k] == null ? null : String(n[k]))))] as const);
    const totalFederal = total(porTributo.map(([, v]) => v));
    return {
      ...base,
      relatorio: {
        titulo: "ISS e retenções",
        subtitulo: `${nomeEscopo} · competência ${periodo(f.de, f.ate)}`,
        colunas: [{ rotulo: "Município de prestação", largura: 1.6 }, { rotulo: "Notas", tipo: "inteiro" }, { rotulo: "Receita", tipo: "valor" }, { rotulo: "ISS no DAS (sem retenção)", tipo: "valor" }, { rotulo: "Com ISS retido", tipo: "valor" }, { rotulo: "Alíquota retida" }, { rotulo: "ISS retido pelo tomador", tipo: "valor" }, { rotulo: "Retenções federais", tipo: "valor" }],
        linhas: grupos.map((g) => [
          g.codigo ? (nome.get(g.codigo) ?? `IBGE ${g.codigo}`) : "Sem município",
          g.notas, g.receita, g.semRetencao, g.comRetencao,
          g.aliquotas.length ? g.aliquotas.map((x) => `${x.replace(".", ",")}%`).join(", ") : "—",
          g.issRetido,
          federalPorMunicipio.get(g.codigo) ?? "0.00",
        ]),
        total: ["Total", grupos.reduce((s, g) => s + g.notas, 0), total(grupos.map((g) => g.receita)), total(grupos.map((g) => g.semRetencao)), comRet, null, total(grupos.map((g) => g.issRetido)), totalFederal],
        destaques: [
          { rotulo: "Receita do período", valor: `R$ ${valorCurto(total(grupos.map((g) => g.receita)))}` },
          { rotulo: "Receita com ISS retido", valor: `R$ ${valorCurto(comRet)}`, sub: "no PGDAS-D: com retenção de ISS" },
          { rotulo: "ISS retido pelos tomadores", valor: `R$ ${valorCurto(total(grupos.map((g) => g.issRetido)))}` },
          { rotulo: "Retenções federais", valor: `R$ ${valorCurto(totalFederal)}`, sub: "INSS, IRRF, CSLL, PIS e COFINS" },
        ],
        observacoes: [
          "Só notas autorizadas. Sem retenção, o ISS é recolhido no DAS e o valor sai no cálculo do PGDAS-D, não aqui.",
          "No PGDAS-D, informe a receita com ISS retido separada, para não pagar o ISS duas vezes.",
          semLer ? `${semLer} ${semLer === 1 ? "nota importada ainda não entra" : "notas importadas ainda não entram"} aqui: faltam os impostos lidos do XML (use Importar → Buscar notas na Receita).` : "Inclui as notas importadas do ADN ou de XML. Canceladas e substituídas não entram.",
          `Retenções federais no período: ${porTributo.map(([rot, v]) => `${rot} R$ ${valorCurto(v)}`).join(" · ")}.`,
        ],
        vazio: "Nenhuma nota autorizada neste período.",
      },
    };
  }

  /* ---------------------------------------------------------------- 4. Notas tomadas (ADN) */
  if (chave === "tomadas") {
    const docs = await todas((a, b) => {
      let q = db.from("documento").select("id, empresa_id, numero_nfse, competencia, outra_parte, outra_parte_documento, valor, criado_em, empresa:empresa_id(razao_social)")
        .eq("tipo", "xml_origem").eq("papel", "tomada").gte("competencia", ini).lt("competencia", `${somarMeses(f.ate, 1)}-01`)
        .order("competencia").order("criado_em").range(a, b);
      if (empresaId) q = q.eq("empresa_id", empresaId);
      return q;
    });
    return {
      ...base,
      relatorio: {
        titulo: "Notas tomadas (ADN)",
        subtitulo: `${nomeEscopo} · competência ${periodo(f.de, f.ate)}`,
        colunas: [{ rotulo: "Nº NFS-e" }, { rotulo: "Compet." }, ...(varias ? [{ rotulo: "Empresa (tomadora)", largura: 1.4 }] : []), { rotulo: "Prestador", largura: 1.8 }, { rotulo: "CPF/CNPJ do prestador" }, { rotulo: "Valor", tipo: "valor" as const }, { rotulo: "XML" }],
        linhas: docs.map((d) => [
          d.numero_nfse ?? "—", mesAno(d.competencia),
          ...(varias ? [um<{ razao_social: string }>(d.empresa)?.razao_social ?? "—"] : []),
          d.outra_parte ?? "—", documento(d.outra_parte_documento), d.valor == null ? null : String(d.valor),
          { texto: "baixar", href: `/api/documentos/${d.id}` },
        ]),
        total: [`Total tomado (${docs.length} ${docs.length === 1 ? "nota" : "notas"})`, null, ...(varias ? [null] : []), null, null, total(docs.map((d) => d.valor)), null],
        observacoes: ["Notas baixadas do ADN em que a empresa é a tomadora. Para trazer notas novas, use Importar → Buscar no ADN."],
        vazio: "Nenhuma nota tomada neste período. Use Importar → Buscar no ADN para baixar as notas da Receita.",
      },
    };
  }

  /* ---------------------------------------------------------------- 5. Canceladas, substituídas e rejeitadas */
  if (chave === "ocorrencias") {
    const tipos = f.tipo && ["cancelada", "substituida", "rejeitada"].includes(f.tipo) ? [f.tipo] : ["cancelada", "substituida", "rejeitada"];
    const notas = await todas((a, b) => {
      let q = db.from("nota").select("id, empresa_id, situacao, competencia, valor_servico, numero_nfse, serie_dps, numero_dps, codigo_rejeicao, motivo_rejeicao, criado_por, atualizado_em, empresa:empresa_id(razao_social), tomador:tomador(nome)")
        .in("situacao", tipos).gte("competencia", ini).lte("competencia", fim).order("atualizado_em", { ascending: false }).range(a, b);
      if (empresaId) q = q.eq("empresa_id", empresaId);
      return q;
    });
    const ids = notas.map((n) => n.id);
    const eventos: { nota_id: string; tipo: string; codigo_motivo: string; motivo: string; registrado_por: string; registrado_em: string; nota_substituta_id: string | null }[] = [];
    for (let k = 0; k < ids.length; k += 200) {
      const { data } = await db.from("evento_nota").select("nota_id, tipo, codigo_motivo, motivo, registrado_por, registrado_em, nota_substituta_id").in("nota_id", ids.slice(k, k + 200)).order("registrado_em", { ascending: false });
      eventos.push(...(data ?? []));
    }
    const eventoDe = new Map<string, (typeof eventos)[number]>();
    for (const e of eventos) if (!eventoDe.has(e.nota_id)) eventoDe.set(e.nota_id, e);
    const substitutas = [...new Set(eventos.map((e) => e.nota_substituta_id).filter((x): x is string => Boolean(x)))];
    const { data: subs } = substitutas.length ? await db.from("nota").select("id, numero_nfse, serie_dps, numero_dps").in("id", substitutas) : { data: [] };
    const numSub = new Map((subs ?? []).map((s) => [s.id, numeroNota(s)]));
    const usuarios = [...new Set([...eventos.map((e) => e.registrado_por), ...notas.map((n) => n.criado_por)].filter((x): x is string => Boolean(x)))];
    const { data: perfis } = usuarios.length ? await db.from("perfil_usuario").select("usuario_id, nome, email").in("usuario_id", usuarios) : { data: [] };
    const nomeUsuario = new Map((perfis ?? []).map((p) => [p.usuario_id, p.nome ?? p.email ?? "—"]));

    const selo: Record<string, Selo> = { cancelada: { selo: "cancelada", texto: "Cancelada" }, substituida: { selo: "substituida", texto: "Substituída" }, rejeitada: { selo: "rejeitada", texto: "Rejeitada" } };
    const linhas: Celula[][] = notas.map((n) => {
      const e = eventoDe.get(n.id);
      const motivo = n.situacao === "rejeitada"
        ? [n.codigo_rejeicao, n.motivo_rejeicao].filter(Boolean).join(" · ") || "—"
        : e ? `${e.codigo_motivo} · ${e.motivo}${e.nota_substituta_id ? ` (substituída pela ${numSub.get(e.nota_substituta_id) ?? "nova nota"})` : ""}` : "—";
      const quem = n.situacao === "rejeitada" ? n.criado_por : e?.registrado_por;
      return [
        ...(varias ? [um<{ razao_social: string }>(n.empresa)?.razao_social ?? "—"] : []),
        { texto: numeroNota(n), href: `/notas/${n.id}` },
        mesAno(n.competencia),
        um<{ nome: string }>(n.tomador)?.nome ?? "—",
        n.valor_servico == null ? null : String(n.valor_servico),
        selo[n.situacao] ?? { selo: n.situacao, texto: n.situacao },
        dataBR(e?.registrado_em ?? n.atualizado_em, true),
        motivo,
        quem ? (nomeUsuario.get(quem) ?? "escritório") : "—",
      ];
    });
    // NFS-e importadas canceladas ou substituídas na Receita (eventos do ADN)
    const tiposImp = tipos.filter((t) => t !== "rejeitada");
    const impFora = tiposImp.length ? (await importadasPrestadas(ini, fim)).filter((d) => d.situacao && tiposImp.includes(d.situacao)) : [];
    const chavesImp = impFora.map((d) => d.chave_acesso).filter((x): x is string => Boolean(x));
    const eventoImp = new Map<string, { codigo: string; ocorrido_em: string | null; chave_substituta: string | null }>();
    for (let k = 0; k < chavesImp.length; k += 100) {
      const { data } = await db.from("nfse_evento_adn").select("chave_nfse, codigo, ocorrido_em, chave_substituta").in("chave_nfse", chavesImp.slice(k, k + 100)).neq("efeito", "nenhum");
      for (const e of data ?? []) eventoImp.set(e.chave_nfse, e);
    }
    const DESCRICAO_EVENTO: Record<string, string> = { "101101": "Cancelada pelo emitente", "105102": "Cancelada por substituição", "105104": "Cancelamento deferido em análise fiscal", "305101": "Cancelada de ofício" };
    for (const d of impFora) {
      const e = d.chave_acesso ? eventoImp.get(d.chave_acesso) : undefined;
      linhas.push([
        ...(varias ? [nomeEmpresa(d.empresa_id)] : []),
        `${d.numero_nfse ?? "—"} (importada)`,
        mesAno(d.competencia),
        d.outra_parte ?? "—",
        d.valor == null ? null : String(d.valor),
        selo[d.situacao!] ?? { selo: d.situacao!, texto: d.situacao! },
        dataBR(e?.ocorrido_em, true),
        e ? `${DESCRICAO_EVENTO[e.codigo] ?? `Evento ${e.codigo}`} (na Receita)` : "Substituída por outra NFS-e",
        "Receita (ADN)",
      ]);
    }
    const conta = (s: string) => notas.filter((n) => n.situacao === s).length + impFora.filter((d) => d.situacao === s).length;
    return {
      ...base,
      relatorio: {
        titulo: "Canceladas, substituídas e rejeitadas",
        subtitulo: `${nomeEscopo} · competência ${periodo(f.de, f.ate)}`,
        colunas: [...(varias ? [{ rotulo: "Empresa", largura: 1.3 }] : []), { rotulo: "Nota" }, { rotulo: "Compet." }, { rotulo: "Tomador", largura: 1.3 }, { rotulo: "Valor", tipo: "valor" as const }, { rotulo: "Tipo", tipo: "selo" as const }, { rotulo: "Data" }, { rotulo: "Motivo / rejeição", largura: 2.6 }, { rotulo: "Por" }],
        linhas,
        destaques: [
          { rotulo: "Canceladas", valor: String(conta("cancelada")) },
          { rotulo: "Substituídas", valor: String(conta("substituida")) },
          { rotulo: "Rejeitadas (a corrigir)", valor: String(conta("rejeitada")) },
        ],
        observacoes: ["Rejeitada é a nota que a Receita recusou e ainda não foi corrigida: abra a nota para corrigir e reenviar.", "Notas importadas aparecem aqui quando o ADN traz o cancelamento ou a substituição feita no portal da Receita."],
        vazio: "Nenhuma nota cancelada, substituída ou rejeitada neste período.",
      },
    };
  }

  /* ---------------------------------------------------------------- 6. Resumo da carteira (escritório) */
  if (!escritorio) throw new Error("O resumo da carteira é só para o escritório.");
  const c = f.competencia;
  const doRegime = empresas.filter((e) => !f.regime || e.regime === f.regime);
  const [emitidas, importadasCarteira, pendentes, certs] = await Promise.all([
    todas((a, b) => db.from("nota").select("empresa_id, competencia, valor_servico, chave_acesso").eq("situacao", "autorizada")
      .gte("competencia", `${somarMeses(c, -12)}-01`).lte("competencia", `${c}-01`).order("empresa_id").range(a, b)),
    importadasPrestadas(`${somarMeses(c, -12)}-01`, `${c}-01`),
    todas((a, b) => db.from("nota").select("empresa_id, situacao").in("situacao", ["rejeitada", "na_fila", "enviando"]).order("empresa_id").range(a, b)),
    db.from("certificado").select("empresa_id, valido_ate").eq("ativo", true),
  ]);
  const foraCarteira = await foraNaReceita();
  const notas = [
    ...emitidas.filter((n) => situacaoEfetiva({ situacao: "autorizada", chave_acesso: n.chave_acesso }, foraCarteira) === "autorizada"),
    ...importadasCarteira.filter((d) => (d.situacao ?? "autorizada") === "autorizada").map((d) => ({ empresa_id: d.empresa_id, competencia: d.competencia, valor_servico: d.valor })),
  ];
  const anoIni = `${c.slice(0, 4)}-01`;
  const certDe = new Map((certs.data ?? []).map((x) => [x.empresa_id, x.valido_ate as string]));
  const linhas: Celula[][] = [];
  const somaMes: string[] = [];
  let qtdMes = 0;
  let atencao = 0;
  for (const e of doRegime) {
    const daEmpresa = notas.filter((n) => n.empresa_id === e.id && n.competencia && n.valor_servico != null);
    const noMes = daEmpresa.filter((n) => n.competencia!.slice(0, 7) === c);
    const valorMes = total(noMes.map((n) => n.valor_servico));
    // ano até o mês escolhido (as notas lidas começam 12 meses antes, então o ano está inteiro nelas)
    const noAno = total(daEmpresa.filter((n) => n.competencia!.slice(0, 7) >= anoIni && n.competencia!.slice(0, 7) <= c).map((n) => n.valor_servico));
    const rbt12 = total(daEmpresa.filter((n) => n.competencia!.slice(0, 7) < c).map((n) => n.valor_servico));
    const pend: Selo[] = [];
    const rej = pendentes.filter((p) => p.empresa_id === e.id && p.situacao === "rejeitada").length;
    const fila = pendentes.filter((p) => p.empresa_id === e.id && p.situacao !== "rejeitada").length;
    if (rej) pend.push({ selo: "rejeitada", texto: `${rej} rejeitada${rej > 1 ? "s" : ""}` });
    if (fila) pend.push({ selo: "na_fila", texto: `${fila} na fila` });
    const pct = percentualLimite(noAno, e.regime);
    if (pct != null && pct >= AVISO_LIMITE * 100) pend.push({ selo: pct >= 100 ? "rejeitada" : "na_fila", texto: `${pct.toLocaleString("pt-BR")}% do limite ${e.regime}` });
    if (!noMes.length) pend.push({ selo: "alerta", texto: "sem notas no mês" });
    const validade = certDe.get(e.id);
    const dias = validade ? diasParaVencer(new Date(validade)) : null;
    const cert: Celula = dias == null ? { selo: "rejeitada", texto: "sem certificado" }
      : dias < 0 ? { selo: "rejeitada", texto: `vencido em ${dataBR(validade)}` }
        : dias <= 30 ? { selo: "na_fila", texto: `vence em ${dias} ${dias === 1 ? "dia" : "dias"}` }
          : `vence ${dataBR(validade)}`;
    if (pend.some((p) => p.selo !== "alerta") || (dias != null && dias <= 30) || dias == null) atencao++;
    somaMes.push(valorMes);
    qtdMes += noMes.length;
    linhas.push([
      { texto: e.razao_social, href: `/api/empresa-atual?id=${e.id}&para=/painel` },
      documento(e.cnpj), rotuloRegime(e.regime), noMes.length, valorMes, noAno, rbt12,
      pend.length ? pend : { selo: "autorizada", texto: "nenhuma" },
      cert,
    ]);
  }
  return {
    ...base,
    relatorio: {
      titulo: "Resumo da carteira",
      subtitulo: `${f.regime ? `Empresas ${rotuloRegime(f.regime)}` : "Todas as empresas"} · competência ${mesAno(c)}`,
      colunas: [{ rotulo: "Empresa", largura: 1.6 }, { rotulo: "CNPJ" }, { rotulo: "Regime" }, { rotulo: "Notas no mês", tipo: "inteiro" }, { rotulo: "Faturado no mês", tipo: "valor" }, { rotulo: `Acumulado ${c.slice(0, 4)}`, tipo: "valor" }, { rotulo: "RBT12", tipo: "valor" }, { rotulo: "Pendências", tipo: "selo", largura: 1.4 }, { rotulo: "Certificado", tipo: "selo" }],
      linhas,
      total: [`${doRegime.length} ${doRegime.length === 1 ? "empresa" : "empresas"}`, null, null, qtdMes, somaMes.length ? somar(...somaMes) : "0.00", null, null, null, null],
      destaques: [
        { rotulo: "Empresas", valor: String(doRegime.length) },
        { rotulo: `Notas em ${mesLongo(c)}`, valor: String(qtdMes) },
        { rotulo: `Faturado em ${mesLongo(c)}`, valor: `R$ ${valorCurto(somaMes.length ? somar(...somaMes) : "0.00")}` },
        { rotulo: "Precisam de atenção", valor: String(atencao), sub: "rejeitadas, fila, limite ou certificado" },
      ],
      observacoes: ["Faturamento: notas autorizadas deste sistema mais as prestadas importadas do ADN ou de XML, sem repetir. RBT12: 12 meses anteriores à competência.", "Rejeitadas e notas na fila contam em qualquer competência."],
      vazio: "Nenhuma empresa ativa com estes filtros.",
    },
  };
}

/** "1234.5" → "1.234,50" (para os destaques). */
function valorCurto(v: string): string {
  const [int, dec] = lerValor(v).toFixed(2).split(".");
  return `${int!.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}`;
}
