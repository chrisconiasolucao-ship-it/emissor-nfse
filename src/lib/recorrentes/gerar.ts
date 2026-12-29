import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { boletosDaNota } from "@/lib/boletos/guardar";
import { enviarEmailDaNota } from "@/lib/envio/enviar-email";
import type { NotaParaEnvio } from "@/lib/envio/arquivos";
import { lerEmails } from "@/lib/envio/mensagens";
import { dinheiro, lerValor, reais } from "@/lib/money";
import { colunaObra, exigeObra, FALTA_OBRA, obraDaLinha } from "@/lib/nfse/obra";
import { copiarIbsCbs } from "@/lib/nfse/ibscbs-sugestao";
import { camposFiscaisNota, percentuaisDaLinha } from "@/lib/nfse/retencoes";
import { competenciaDe, descricaoDoMes, proximaEmissao } from "./agenda";

/** Linha de public.nota_recorrente (0035). */
export type Recorrencia = {
  empresa_id: string;
  id: string;
  tomador_id: string;
  servico_id: string | null;
  codigo_tributacao_nacional: string;
  codigo_nbs: string | null;
  descricao: string;
  cod_municipio_prestacao: string;
  valor_servico: string | number;
  iss_retido: boolean;
  aliquota_iss: string | number | null;
  /** 0043; ausente antes do SQL = sem desconto */
  desconto_incondicionado?: string | number | null;
  desconto_condicionado?: string | number | null;
  /** 0044: dados da obra, nos serviços que exigem */
  obra?: unknown;
  /** 0047: IBS/CBS escolhido no agendamento; vazio = o do serviço */
  cclasstrib?: string | null;
  cind_op?: string | null;
  dia: number;
  hora: string;
  inicio: string;
  fim: string | null;
  ativa: boolean;
  enviar_email: boolean;
  proxima_em: string | null;
  ultima_competencia: string | null;
  criado_por: string | null;
} & Record<`pct_ret_${string}`, string | number | null>;

export type ResultadoCriacao = { notaId: string; jaExistia: boolean } | { erro: string };

/**
 * Cria a nota da competência a partir da recorrência e já põe na fila de emissão (mesma fila, numeração de DPS,
 * certificado e conferências da nota feita à mão). Uma nota só por recorrência e competência (índice no banco):
 * se já existir, devolve a existente.
 */
export async function criarNotaDaRecorrencia(db: SupabaseClient, r: Recorrencia, competencia: string, criadoPor: string | null): Promise<ResultadoCriacao> {
  const { data: ja } = await db.from("nota").select("id, situacao").eq("empresa_id", r.empresa_id).eq("recorrencia_id", r.id).eq("competencia", competencia).maybeSingle();
  if (ja) {
    // rascunho ajustado e agendado na tela Repetir mês: na hora marcada, ele mesmo vai para a fila
    if (ja.situacao === "rascunho") {
      const { error } = await db.from("nota").update({ situacao: "na_fila" }).eq("empresa_id", r.empresa_id).eq("id", ja.id).eq("situacao", "rascunho");
      if (error) return { erro: error.message };
      return { notaId: String(ja.id), jaExistia: false };
    }
    return { notaId: String(ja.id), jaExistia: true };
  }
  const { data: emp } = await db.from("empresa").select("ativa, pausada").eq("id", r.empresa_id).maybeSingle();
  if (!emp) return { erro: "Empresa não encontrada." };
  if (!emp.ativa) return { erro: "A empresa está desativada." };

  if (exigeObra(r.codigo_tributacao_nacional) && !obraDaLinha(r.obra)) return { erro: `${FALTA_OBRA} Abra o agendamento em Editar e preencha.` };

  let fiscais: Record<string, string | null>;
  const valor = dinheiro(String(r.valor_servico));
  const aliquota = r.iss_retido && r.aliquota_iss != null ? lerValor(String(r.aliquota_iss)).toFixed(2) : null;
  try {
    fiscais = camposFiscaisNota({
      valorServico: valor,
      issRetido: r.iss_retido,
      aliquotaIss: aliquota,
      pct: percentuaisDaLinha(r),
      descontos: { incondicionado: String(r.desconto_incondicionado ?? "0"), condicionado: String(r.desconto_condicionado ?? "0") },
    });
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
  const { data, error } = await db
    .from("nota")
    .insert({
      empresa_id: r.empresa_id,
      situacao: "na_fila",
      origem: "recorrente",
      recorrencia_id: r.id,
      tomador_id: r.tomador_id,
      servico_id: r.servico_id,
      codigo_tributacao_nacional: r.codigo_tributacao_nacional,
      codigo_nbs: r.codigo_nbs,
      descricao: descricaoDoMes(r.descricao, competencia),
      cod_municipio_prestacao: r.cod_municipio_prestacao,
      valor_servico: valor,
      competencia,
      iss_retido: r.iss_retido,
      aliquota_iss: aliquota,
      ...fiscais,
      ...colunaObra(r.codigo_tributacao_nacional, r.obra),
      ...copiarIbsCbs(r),
      criado_por: criadoPor,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      const { data: outra } = await db.from("nota").select("id").eq("empresa_id", r.empresa_id).eq("recorrencia_id", r.id).eq("competencia", competencia).maybeSingle();
      if (outra) return { notaId: String(outra.id), jaExistia: true };
    }
    return { erro: error.message };
  }
  return { notaId: String(data.id), jaExistia: false };
}

async function avisar(db: SupabaseClient, empresaId: string, notaId: string | null, mensagem: string) {
  const { error } = await db.rpc("fn_avisar", { p_empresa_id: empresaId, p_tipo: "recorrente", p_nota_id: notaId, p_mensagem: mensagem.slice(0, 1000), p_quem: null });
  if (error) console.error(JSON.stringify({ acao: "avisar_recorrente", erro: error.message }));
}

/** Registra o resultado na recorrência (última competência, nota e erro). */
async function registrar(db: SupabaseClient, r: Recorrencia, competencia: string, res: ResultadoCriacao) {
  const campos =
    "erro" in res
      ? { ultimo_erro: res.erro.slice(0, 500), ultimo_erro_em: new Date().toISOString() }
      : {
          ultima_nota_id: res.notaId,
          ultimo_erro: null,
          ultimo_erro_em: null,
          ...(!r.ultima_competencia || competencia > r.ultima_competencia ? { ultima_competencia: competencia } : {}),
        };
  await db.from("nota_recorrente").update(campos).eq("empresa_id", r.empresa_id).eq("id", r.id);
}

/**
 * Passo do worker de emissão (a cada minuto): cria as notas das recorrências cuja hora chegou e agenda a
 * próxima. A próxima é gravada antes de criar a nota (só um worker pega cada recorrência); falha vira aviso
 * ao escritório e aparece na tela de acompanhamento.
 */
export async function rodarRecorrentes(db: SupabaseClient, agora: Date): Promise<{ criadas: number; erros: number }> {
  const { data, error } = await db
    .from("nota_recorrente")
    .select("*")
    .eq("ativa", true)
    .not("proxima_em", "is", null)
    .lte("proxima_em", agora.toISOString())
    .order("proxima_em")
    .limit(30);
  if (error) throw new Error(`recorrentes: ${error.message}`);
  let criadas = 0;
  let erros = 0;
  for (const r of (data ?? []) as Recorrencia[]) {
    const competencia = competenciaDe(new Date(r.proxima_em!));
    const prox = proximaEmissao({ dia: r.dia, hora: r.hora, inicio: r.inicio, fim: r.fim }, agora, competencia);
    const { data: pegou } = await db
      .from("nota_recorrente")
      .update({ proxima_em: prox?.em.toISOString() ?? null })
      .eq("empresa_id", r.empresa_id)
      .eq("id", r.id)
      .eq("proxima_em", r.proxima_em!)
      .select("id");
    if (!pegou?.length) continue;
    if (r.fim && competencia > r.fim) continue;
    const res = await criarNotaDaRecorrencia(db, r, competencia, r.criado_por);
    await registrar(db, r, competencia, res);
    if ("erro" in res) {
      erros++;
      await avisar(db, r.empresa_id, null, `Nota agendada de ${reais(dinheiro(String(r.valor_servico)))} (${competencia.slice(5, 7)}/${competencia.slice(0, 4)}) não foi criada: ${res.erro}`);
    } else if (!res.jaExistia) criadas++;
  }
  return { criadas, erros };
}

/** Uma nota agendada rejeitada pela Receita vira aviso ao escritório (a tela de acompanhamento mostra em vermelho). */
export async function avisarRejeitadas(db: SupabaseClient, resultados: { nota: string; resultado: string; motivo?: string }[]): Promise<void> {
  const rejeitadas = resultados.filter((r) => r.resultado === "rejeitada");
  if (rejeitadas.length === 0) return;
  const { data } = await db.from("nota").select("id, empresa_id, valor_servico, motivo_rejeicao, tomador:tomador(nome)").in("id", rejeitadas.map((r) => r.nota)).not("recorrencia_id", "is", null);
  for (const n of data ?? []) {
    const nome = (n.tomador as unknown as { nome: string } | null)?.nome ?? "tomador";
    await avisar(db, String(n.empresa_id), String(n.id), `Nota agendada de ${nome} (${reais(dinheiro(String(n.valor_servico)))}) foi rejeitada: ${n.motivo_rejeicao ?? "veja o motivo na nota"}. Corrija e emita de novo.`);
  }
}

type NotaAutorizada = NotaParaEnvio & { autorizada_em: string; recorrencia: { enviar_email: boolean; esperar_boleto?: boolean } | null };

/** Prazo que o e-mail espera o boleto do mês, depois da nota autorizada (pedido do José, 07/12/2026). */
export const ESPERA_BOLETO_MS = 3 * 86_400_000;

/**
 * O e-mail desta nota ainda espera o boleto? Só quando o agendamento manda boleto (esperar_boleto), não há boleto
 * ligado e a nota foi autorizada há menos de 3 dias. Passado o prazo, vai sem o boleto (e o escritório é avisado).
 */
export function esperaBoleto(n: { autorizada_em: string; recorrencia: { esperar_boleto?: boolean } | null }, temBoleto: boolean, agora = Date.now()): boolean {
  return Boolean(n.recorrencia?.esperar_boleto) && !temBoleto && agora - new Date(n.autorizada_em).getTime() < ESPERA_BOLETO_MS;
}

/**
 * Envio automático por e-mail das notas agendadas autorizadas nos últimos 4 dias, uma vez por nota (o envio,
 * certo ou com erro, fica em envio_nota). Sem e-mail no tomador ou com o envio desligado, não manda. Agendamento
 * com boleto: espera o boleto do mês por até 3 dias e manda junto.
 */
export async function enviarEmailsRecorrentes(db: SupabaseClient, base: string, maximo = 3): Promise<number> {
  const desde = new Date(Date.now() - 4 * 86_400_000).toISOString();
  const consulta = (colunasRec: string) => db
    .from("nota")
    .select(`id, empresa_id, situacao, numero_nfse, valor_servico, competencia, documento_id, recorrencia_id, autorizada_em, empresa:empresa_id(razao_social, email), tomador:tomador(nome, email, telefone), recorrencia:nota_recorrente!nota_recorrencia_fk(${colunasRec})`)
    .not("recorrencia_id", "is", null)
    .eq("situacao", "autorizada")
    .gte("autorizada_em", desde)
    .order("autorizada_em")
    .limit(50);
  // banco ainda sem o 0038 (sem esperar_boleto): segue como antes
  let { data, error } = await consulta("enviar_email, esperar_boleto");
  if (error?.code === "42703" || error?.code === "PGRST200") ({ data, error } = await consulta("enviar_email"));
  if (error) throw new Error(`e-mails das recorrentes: ${error.message}`);
  const notas = ((data ?? []) as unknown as NotaAutorizada[]).filter((n) => n.recorrencia?.enviar_email && n.tomador?.email);
  if (notas.length === 0) return 0;
  const { data: envios } = await db.from("envio_nota").select("nota_id").eq("canal", "email").in("nota_id", notas.map((n) => n.id));
  const jaEnviadas = new Set((envios ?? []).map((e) => String(e.nota_id)));
  let enviados = 0;
  let feitos = 0;
  for (const n of notas.filter((x) => !jaEnviadas.has(x.id))) {
    if (feitos >= maximo) break;
    let boletos = 0;
    if (n.recorrencia?.esperar_boleto) {
      boletos = (await boletosDaNota(db, n)).length;
      if (esperaBoleto(n, boletos > 0)) continue;
    }
    feitos++;
    const lidos = lerEmails(n.tomador!.email!);
    if ("erro" in lidos) {
      await db.from("envio_nota").insert({ empresa_id: n.empresa_id, nota_id: n.id, canal: "email", destinatario: n.tomador!.email!.slice(0, 300), situacao: "falhou", erro: lidos.erro });
      await avisar(db, n.empresa_id, n.id, `A nota agendada de ${n.tomador!.nome} não foi por e-mail: ${lidos.erro}. Corrija o e-mail no cadastro do tomador e envie pela nota.`);
      continue;
    }
    const r = await enviarEmailDaNota(db, n, lidos.emails, { base, criadoPor: null });
    if ("ok" in r) {
      enviados++;
      if (n.recorrencia?.esperar_boleto && boletos === 0) {
        await avisar(db, n.empresa_id, n.id, `A nota agendada de ${n.tomador!.nome} (${n.competencia ? `${n.competencia.slice(5, 7)}/${n.competencia.slice(0, 4)}` : ""}) foi por e-mail SEM o boleto: ele não foi anexado em 3 dias. Anexe o boleto na nota e envie de novo pelo botão de e-mail.`);
      }
    }
    else if (r.registrado) await avisar(db, n.empresa_id, n.id, `A nota agendada de ${n.tomador!.nome} não foi por e-mail: ${r.erro}`);
    else console.error(JSON.stringify({ acao: "email_recorrente", nota: n.id, erro: r.erro }));
  }
  return enviados;
}
