import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aliquotaParaNotas, anexoDoCAtv, dozeMeses, janelaDoRbt12, mesAntes, montarApuracao, receitaParaGuardar, receitasDasNotas, type MesHistorico } from "@/lib/das/apuracao";
import type { AnexoAtividade } from "@/lib/das/calculo";
import { semDuplicadas } from "@/lib/notas/importadas";

/**
 * Dados da apuração de um mês para a tela do TEU DAS e para "Usar nas notas": matriz e filiais (mesmo CNPJ básico)
 * juntas, notas do sistema e do ADN, histórico de 12 meses e o próprio mês apurado.
 */
export async function carregarApuracao(db: SupabaseClient, empresa: { id: string; cnpj: string; contaId?: string }, competencia: string) {
  const meses = janelaDoRbt12(competencia);
  // a alíquota das notas de M + 2 usa os 12 meses até M: na janela nova o mês anterior fica fora de `meses`
  const paraNotas = dozeMeses(mesAntes(competencia, -1));
  const comMes = [...new Set([...meses, ...paraNotas, competencia])];
  // Matriz e filiais (empresas da conta com o mesmo CNPJ básico) apuram juntas: um RBT12, uma parcela por estabelecimento.
  // com o cliente admin (sem RLS), contaId limita o grupo à conta da empresa
  let q = db.from("empresa").select("id, cnpj, cod_municipio, cativ_sn, regime_iss, das_inicio_atividade")
    .like("cnpj", `${empresa.cnpj.slice(0, 8)}%`).eq("ativa", true);
  if (empresa.contaId) q = q.eq("conta_id", empresa.contaId);
  const { data: grupo } = await q;
  const estabs = (grupo ?? []).length > 0 ? grupo! : [];
  const ids = estabs.map((e) => String(e.id));
  const emp = estabs.find((e) => e.id === empresa.id);
  const [{ data: notas }, { data: importadas }, { data: servicos }, { data: hist, error: erroHist }] = await Promise.all([
    db.from("nota").select("empresa_id, numero_nfse, valor_servico, iss_retido, servico_id, documento_id, cod_municipio_prestacao").in("empresa_id", ids).eq("situacao", "autorizada").eq("competencia", competencia).limit(20000),
    db.from("nfse_importada").select("empresa_id, numero_nfse, valor, iss_retido, cod_municipio, situacao, lida").in("empresa_id", ids).eq("papel", "prestada").eq("competencia", competencia).limit(20000),
    db.from("servico").select("id, cativ_sn").in("empresa_id", ids),
    db.from("das_historico").select("empresa_id, competencia, receita, folha, origem").in("empresa_id", ids).in("competencia", comMes),
  ]);
  // município de incidência das notas do sistema: lido do XML autorizado (nfse_valores); sem ele, o da prestação
  const docs = (notas ?? []).map((n) => n.documento_id).filter(Boolean) as string[];
  const { data: valores } = docs.length ? await db.from("nfse_valores").select("documento_id, cod_municipio").in("documento_id", docs) : { data: [] };
  const incid = new Map((valores ?? []).map((v) => [String(v.documento_id), (v.cod_municipio as string | null) ?? null]));
  const cativ = new Map((servicos ?? []).map((x) => [String(x.id), (x.cativ_sn as string | null) ?? null]));
  const estab = new Map(estabs.map((e) => [String(e.id), e]));
  const daNota = (empresaId: string) => {
    const e = estab.get(empresaId);
    return { estabelecimento: String(e?.cnpj ?? ""), municipioEstabelecimento: (e?.cod_municipio as string | null) ?? null, cativEmpresa: (e?.cativ_sn as string | null) ?? null };
  };
  const doSistema = (notas ?? []).map((n) => ({
    ...daNota(String(n.empresa_id)),
    valor_servico: n.valor_servico, iss_retido: n.iss_retido,
    cativ_sn: n.servico_id ? cativ.get(String(n.servico_id)) ?? null : null,
    municipioIncidencia: (n.documento_id ? incid.get(String(n.documento_id)) : null) ?? (n.cod_municipio_prestacao as string | null) ?? null,
  }));
  const fora = semDuplicadas((importadas ?? []).map((i) => ({ ...i, empresa_id: String(i.empresa_id), numero_nfse: (i.numero_nfse as string | null) ?? null })),
    (notas ?? []).map((n) => ({ empresa_id: String(n.empresa_id), numero_nfse: (n.numero_nfse as string | null) ?? null })))
    .filter((i) => i.situacao === "autorizada" && i.valor !== null);
  const naoLidas = fora.filter((i) => !i.lida).length;
  const doAdn = fora.map((i) => ({
    ...daNota(i.empresa_id),
    valor_servico: i.valor as number | string, iss_retido: Boolean(i.iss_retido), cativ_sn: null,
    municipioIncidencia: (i.cod_municipio as string | null) ?? null,
  }));
  // histórico: o desta empresa primeiro; mês que faltar vem de outro estabelecimento (o extrato é do CNPJ básico)
  const todasLinhas = (hist ?? []) as (MesHistorico & { origem: string; empresa_id: string })[];
  const historico = todasLinhas.filter((h) => h.empresa_id === empresa.id);
  const doMesNoGrupo = (m: string) => historico.find((h) => h.competencia === m) ?? todasLinhas.find((h) => h.competencia === m);
  type Linha = MesHistorico & { origem: string; empresa_id: string };
  const doGrupo = meses.map(doMesNoGrupo).filter((h): h is Linha => Boolean(h));
  const doGrupoNotas = paraNotas.filter((m) => m !== competencia).map(doMesNoGrupo).filter((h): h is Linha => Boolean(h));
  const a = montarApuracao({
    competencia,
    notas: [...doSistema, ...doAdn],
    historico: doGrupo,
    cativEmpresa: (emp?.cativ_sn as string | null) ?? null,
    issFixo: emp?.regime_iss === "sociedade_profissionais",
    inicioAtividade: (emp?.das_inicio_atividade as string | null) ?? null,
  });
  if (naoLidas > 0) a.avisos.unshift(`${naoLidas} ${naoLidas === 1 ? "nota importada do ADN ainda não foi lida" : "notas importadas do ADN ainda não foram lidas"}: o ISS retido e o município delas podem mudar o valor.`);
  if (doAdn.length > 0) a.avisos.push(`${doAdn.length} ${doAdn.length === 1 ? "nota emitida fora do sistema (ADN) entrou" : "notas emitidas fora do sistema (ADN) entraram"} na receita do mês.`);
  // alíquota das notas de M + 2: anexos das notas do mês, mais o da empresa (para quem ainda não emitiu)
  const doCadastro = anexoDoCAtv((emp?.cativ_sn as string | null) ?? null);
  const anexos = new Set<AnexoAtividade>(receitasDasNotas([...doSistema, ...doAdn], (emp?.cativ_sn as string | null) ?? null, false).receitas.map((r) => r.anexo));
  if (doCadastro && doCadastro !== "fora") anexos.add(doCadastro);
  if (anexos.size === 0) anexos.add("III");
  const guardado = historico.find((h) => h.competencia === competencia) ?? todasLinhas.find((h) => h.competencia === competencia);
  // receita guardada pelas notas: vale a soma de agora, para nota nova ou cancelada entrar na conta
  const mesApurado = guardado && { ...guardado, ...receitaParaGuardar(guardado, a.receitaDoMes) };
  const proxima = aliquotaParaNotas({
    competencia,
    historico: mesApurado ? [...doGrupoNotas, mesApurado] : doGrupoNotas,
    receitaDoMes: a.receitaDoMes,
    inicioAtividade: (emp?.das_inicio_atividade as string | null) ?? null,
    anexos: [...anexos],
  });
  const { data: guardadas } = await db.from("das_aliquota").select("anexo, aliquota, competencia_base, origem").eq("empresa_id", empresa.id).eq("competencia", proxima.competenciaNotas);
  return { meses, estabs, emp, historico, doGrupo, mesApurado: mesApurado ?? null, notasDoMes: [...doSistema, ...doAdn], a, proxima, erroHist, guardadas: (guardadas ?? []) as { anexo: string; aliquota: number | string; competencia_base: string; origem: string }[] };
}
