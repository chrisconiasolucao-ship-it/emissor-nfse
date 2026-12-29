import { rotuloRegime } from "@/lib/empresa/regime";
import { Suspense } from "react";
import { CampoCnpj } from "@/components/campo-cnpj";
import { CampoMunicipio } from "@/components/campo-municipio";
import { PassosNota, type Escolhido } from "@/components/passos-nota";
import { CamposTomador } from "@/components/campos-tomador";
import { Janela } from "@/components/janela";
import Link from "next/link";
import { CamposServico } from "@/components/campos-servico";
import { Formulario } from "@/components/formulario";
import { eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { empresaAtual } from "@/lib/empresa-atual";
import { competenciaAtual } from "@/lib/importacao/repetir-mes";
import { lerNfse, type ModeloNota } from "@/lib/nfse/nfse-parser";
import { obraDaLinha, type Obra } from "@/lib/nfse/obra";
import { codigo6 } from "@/lib/nfse/ibscbs-sugestao";
import { ibsCbsParaTela, levaIbsCbs } from "@/lib/nfse/ibscbs-nota";
import type { IbsCbsDaNota } from "@/components/campos-ibscbs-nota";
import { avisoCompetenciaAnterior } from "@/lib/nfse/regra-municipio";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dinheiro, reais } from "@/lib/money";
import { codigoServico, documento } from "@/lib/formato";
import { supabaseServidor } from "@/lib/supabase/server";
import { calcularNota, descontoTela, EXEMPLO_RETENCAO, lerPercentual, percentuaisDaLinha, ROTULO_RETENCAO, TRIBUTOS_RETIDOS, type PercentuaisRetencao } from "@/lib/nfse/retencoes";
import { salvarNota } from "../actions";
import { salvarTomador } from "../../cadastros/actions";

/** pct_ret_* do banco → campos ret_* do formulário ("11,00") */
function retencoesTela(l: Record<string, unknown>): Valores {
  const pct = percentuaisDaLinha(l);
  return Object.fromEntries(TRIBUTOS_RETIDOS.map((t) => [`ret_${t}`, pct[t] ? pct[t]!.replace(".", ",") : ""]));
}

/** Líquido para o resumo; vazio se algum campo ainda não fecha. */
function liquidoResumo(v: Valores, retido: boolean): string | null {
  try {
    if (!v.valor) return null;
    const pct: PercentuaisRetencao = {};
    for (const t of TRIBUTOS_RETIDOS) pct[t] = lerPercentual(v[`ret_${t}`] ?? "");
    return calcularNota({ valorServico: v.valor, issRetido: retido, aliquotaIss: retido ? v.aliquota_iss : null, pct, descontos: { incondicionado: v.desconto_incondicionado, condicionado: v.desconto_condicionado } }).valorLiquido;
  } catch {
    return null;
  }
}

type Valores = Partial<Record<string, string>>;

/** Nota avulsa, a partir de nota anterior (?modelo=<nota>), de XML importado (?documento=<doc>) ou substituição (?substitui=<nota>). */
export default async function NovaNota({ searchParams }: { searchParams: Promise<{ empresa?: string; modelo?: string; documento?: string; substitui?: string; editar?: string; tomador?: string; servico?: string; tdoc?: string; tnome?: string; scod?: string; sdesc?: string }> }) {
  const perfil = await perfilAtual();
  const busca = await searchParams;
  // a empresa aberta no menu já é o passo 1
  const aberta = await empresaAtual(perfil);
  const p = { ...busca, empresa: busca.empresa ?? aberta?.id };
  const db = await supabaseServidor();
  const { data: empresas } = await db.from("empresa").select("id, razao_social, cnpj, regime, cod_municipio, regime_iss").eq("ativa", true).order("razao_social");
  const empresaPadrao = p.empresa ?? (eEscritorio(perfil) ? undefined : (perfil.empresaId ?? undefined));
  let v: Valores = { competencia: competenciaAtual().slice(0, 7) };
  let retido = false;
  let obra: Obra | null = null;
  // IBS/CBS escolhido na nota de origem e o serviço dela (para completar o cadastro)
  let escolhaIbs: { cclasstrib?: string | null; cind_op?: string | null } = {};
  let servicoOrigem: string | null = null;
  let origem: "avulsa" | "modelo" = "avulsa";
  let titulo = "Nova nota";

  const deNota = p.editar ?? p.modelo ?? p.substitui;
  if (deNota) {
    const { data: n } = await db.from("nota").select("*, tomador:tomador(*)").eq("id", deNota).maybeSingle();
    if (n) {
      const t = (n.tomador ?? {}) as Record<string, string | null>;
      v = {
        ...v,
        empresa_id: n.empresa_id,
        tomador_tipo: t.tipo_documento ?? "CPF",
        tomador_documento: t.documento ?? "",
        tomador_nome: t.nome ?? "",
        tomador_email: t.email ?? "",
        tomador_cep: t.cep ?? "",
        tomador_cod_municipio: t.cod_municipio ?? "",
        tomador_logradouro: t.logradouro ?? "",
        tomador_numero: t.numero ?? "",
        tomador_complemento: t.complemento ?? "",
        tomador_bairro: t.bairro ?? "",
        codigo_tributacao_nacional: n.codigo_tributacao_nacional ?? "",
        codigo_nbs: n.codigo_nbs ?? "",
        descricao: n.descricao,
        cod_municipio_prestacao: n.cod_municipio_prestacao ?? "",
        valor: n.valor_servico == null ? "" : String(n.valor_servico),
        aliquota_iss: n.aliquota_iss == null ? "" : String(n.aliquota_iss),
        desconto_incondicionado: descontoTela(n.desconto_incondicionado),
        desconto_condicionado: descontoTela(n.desconto_condicionado),
        ...retencoesTela(n),
      };
      retido = Boolean(n.iss_retido);
      obra = obraDaLinha(n.obra);
      escolhaIbs = { cclasstrib: n.cclasstrib, cind_op: n.cind_op };
      servicoOrigem = n.servico_id ?? null;
      if (p.editar) {
        v.id = n.id;
        v.competencia = n.competencia?.slice(0, 7) ?? v.competencia;
        titulo = "Editar rascunho";
      } else origem = "modelo";
      if (p.substitui) titulo = `Substituir a NFS-e ${n.numero_nfse ?? ""}`;
    }
  } else if (p.documento) {
    // XML importado (ADN ou upload): lido no servidor, depois de a RLS confirmar que o usuário vê o documento
    const { data: doc } = await db.from("documento").select("empresa_id, storage_path").eq("id", p.documento).maybeSingle();
    if (doc) {
      const arq = await supabaseAdmin().storage.from("documentos").download(doc.storage_path);
      if (arq.data) {
        try {
          const m: ModeloNota = lerNfse(await arq.data.text());
          origem = "modelo";
          v = {
            ...v,
            empresa_id: doc.empresa_id,
            documento_origem_id: p.documento,
            tomador_tipo: m.tomador?.tipoDocumento === "CNPJ" ? "CNPJ" : "CPF",
            tomador_documento: m.tomador?.documento ?? "",
            tomador_nome: m.tomador?.nome ?? "",
            tomador_email: m.tomador?.email ?? "",
            tomador_cep: m.tomador?.endereco?.cep ?? "",
            tomador_cod_municipio: m.tomador?.endereco?.codMunicipio ?? "",
            tomador_logradouro: m.tomador?.endereco?.logradouro ?? "",
            tomador_numero: m.tomador?.endereco?.numero ?? "",
            tomador_bairro: m.tomador?.endereco?.bairro ?? "",
            codigo_tributacao_nacional: m.servico.codigoTributacaoNacional,
            codigo_nbs: m.servico.codigoNbs ?? "",
            descricao: m.servico.descricao,
            cod_municipio_prestacao: m.servico.codMunicipioPrestacao ?? "",
            valor: m.valorServico,
            aliquota_iss: m.aliquotaIss ?? "",
            desconto_incondicionado: descontoTela(m.descontoIncondicionado),
            desconto_condicionado: descontoTela(m.descontoCondicionado),
          };
          retido = m.issRetido;
          obra = m.servico.obra;
          titulo = `Nova nota a partir da NFS-e ${m.numeroNfse ?? ""}`;
        } catch {
          /* XML fora do padrão: formulário em branco */
        }
      }
    }
  }
  // cadastros salvos escolhidos no topo da tela (?tomador=<id>&servico=<id>) preenchem por cima
  let tomadorEsc: Escolhido = null;
  let servicoEsc: Escolhido = null;
  let servicoId: string | undefined;
  // tomador novo: abre a janela de cadastro; ao gravar, volta para cá com ?tomador=<id>
  let novoTomador: { tipo_documento: string; documento: string; nome: string } | null = null;
  const semTomador = new URLSearchParams();
  for (const [k, val] of Object.entries(busca)) if (val && !["tomador", "tdoc", "tnome"].includes(k)) semTomador.set(k, String(val));
  if (p.empresa) semTomador.set("empresa", p.empresa);
  const voltarNota = `/notas/nova?${semTomador.toString()}`;
  if (p.tomador === "novo" && p.empresa) {
    const doc = (p.tdoc ?? "").replace(/\D/g, "");
    novoTomador = { tipo_documento: doc.length === 14 ? "CNPJ" : "CPF", documento: doc, nome: p.tnome ?? "" };
  } else if (p.tomador && p.empresa) {
    const { data: t } = await db.from("tomador").select("*").eq("empresa_id", p.empresa).eq("id", p.tomador).maybeSingle();
    if (t) {
      v = {
        ...v,
        empresa_id: p.empresa,
        tomador_tipo: t.tipo_documento === "CNPJ" ? "CNPJ" : "CPF",
        tomador_documento: t.documento ?? "",
        tomador_nome: t.nome ?? "",
        tomador_email: t.email ?? "",
        tomador_cep: t.cep ?? "",
        tomador_cod_municipio: t.cod_municipio ?? "",
        tomador_logradouro: t.logradouro ?? "",
        tomador_numero: t.numero ?? "",
        tomador_complemento: t.complemento ?? "",
        tomador_bairro: t.bairro ?? "",
      };
      tomadorEsc = { titulo: t.nome, detalhe: `${t.tipo_documento} ${documento(t.documento)}`, origem: t.origem ?? undefined };
    }
  }
  if (p.servico === "novo" && p.empresa) {
    v = { ...v, empresa_id: p.empresa, codigo_tributacao_nacional: p.scod ?? "", descricao: p.sdesc ?? "" };
    servicoEsc = { titulo: "Novo serviço", detalhe: "Informe o código de tributação e a descrição abaixo. Ele fica salvo nos serviços da empresa.", novo: true };
  } else if (p.servico && p.empresa) {
    const { data: sv } = await db.from("servico").select("*").eq("empresa_id", p.empresa).eq("id", p.servico).maybeSingle();
    if (sv) {
      v = {
        ...v,
        empresa_id: p.empresa,
        codigo_tributacao_nacional: sv.codigo_tributacao_nacional ?? "",
        codigo_nbs: sv.codigo_nbs ?? "",
        descricao: sv.descricao ?? "",
        cod_municipio_prestacao: sv.cod_municipio_prestacao ?? v.cod_municipio_prestacao ?? "",
        valor: sv.valor_padrao == null ? v.valor : String(sv.valor_padrao),
        aliquota_iss: sv.aliquota_iss == null ? "" : String(sv.aliquota_iss),
        ...retencoesTela(sv),
      };
      retido = Boolean(sv.iss_retido);
      servicoId = String(sv.id);
      escolhaIbs = {};
      const cod = String(sv.codigo_tributacao_nacional ?? "");
      servicoEsc = { titulo: sv.nome || String(sv.descricao).slice(0, 80), codigo: codigoServico(cod), detalhe: sv.valor_padrao != null ? `valor padrão ${reais(sv.valor_padrao)}` : "sem valor padrão, informe o valor", origem: sv.origem ?? undefined };
    }
  }
  const unica = !eEscritorio(perfil) && (empresas ?? []).length === 1 ? empresas![0]!.id : undefined;
  const empresaId = v.empresa_id ?? empresaPadrao ?? unica;
  const emp = (empresas ?? []).find((e) => e.id === empresaId);
  const munPadrao = emp?.cod_municipio ?? "";
  // ISS fixo (sociedade de profissionais): o ISS não é calculado nem retido na nota
  const issFixo = emp?.regime_iss === "sociedade_profissionais";
  // município que tinha emissor próprio: avisa sobre competência anterior a 11/2026 (não bloqueia)
  const { data: munSit } = munPadrao ? await db.from("municipio_situacao").select("nome, uf, emissor_nacional").eq("cod_ibge", munPadrao).maybeSingle() : { data: null };
  const avisoCompetencia = munSit
    ? avisoCompetenciaAnterior("2026-10", { codIbge: munPadrao, nome: String(munSit.nome), uf: String(munSit.uf), ativoOperacional: true, emissorNacional: Boolean(munSit.emissor_nacional) })
    : null;
  if (issFixo) retido = false;
  const liquido = liquidoResumo(v, retido);
  const travado = Boolean(deNota || p.documento);
  if (travado && v.tomador_nome) tomadorEsc = { titulo: v.tomador_nome, detalhe: `${v.tomador_tipo} ${documento(v.tomador_documento)}` };
  if (travado && v.descricao) servicoEsc = { titulo: v.descricao.slice(0, 80), codigo: codigoServico(v.codigo_tributacao_nacional) };
  // o formulário aparece quando os três passos estão resolvidos (ou quando a nota vem de outra)
  const pronto = Boolean(emp && (travado || (tomadorEsc && servicoEsc)));
  const falta = !emp ? "a empresa" : !tomadorEsc && !servicoEsc ? "o tomador e o serviço" : !tomadorEsc ? "o tomador" : "o serviço";

  let ibscbs: IbsCbsDaNota | null = null;
  if (pronto && emp && levaIbsCbs(emp.regime)) {
    const idServico = servicoId ?? servicoOrigem;
    const [valores, { data: sv }] = await Promise.all([
      ibsCbsParaTela(db, { empresa_id: emp.id, servico_id: idServico, codigo_tributacao_nacional: v.codigo_tributacao_nacional ?? "", codigo_nbs: v.codigo_nbs || null, competencia: `${v.competencia}-01`, ...escolhaIbs }, emp.regime),
      idServico
        ? db.from("servico").select("id, codigo_tributacao_nacional, codigo_nbs, cclasstrib, cind_op").eq("empresa_id", emp.id).eq("id", idServico).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    ibscbs = { valores, servico: sv ? { id: String(sv.id), codigo: String(sv.codigo_tributacao_nacional), nbs: sv.codigo_nbs, cclasstrib: codigo6(sv.cclasstrib), cindOp: codigo6(sv.cind_op) } : null };
  }

  return (
    <>
      <div className="cab">
        <div>
          <h1>{titulo}</h1>
          <p>{travado ? "Os dados vêm da nota de origem. Confira e ajuste antes de emitir." : `${aberta ? "Escolha" : "Escolha a empresa, depois"} o tomador e o serviço. Clique na lista ou digite para buscar.`}</p>
        </div>
      </div>
      <div className="duas">
        <div className="pilha">
          <Suspense>
            <PassosNota
              empresas={(empresas ?? []).map((e) => ({ id: e.id, titulo: e.razao_social, detalhe: `CNPJ ${documento(e.cnpj)} · ${rotuloRegime(e.regime)}` }))}
              empresaId={emp?.id}
              empresa={emp ? { titulo: emp.razao_social, detalhe: `CNPJ ${documento(emp.cnpj)} · ${rotuloRegime(emp.regime)}` } : null}
              tomador={tomadorEsc}
              servico={servicoEsc}
              trocarEmpresa={!aberta && (eEscritorio(perfil) || (empresas ?? []).length > 1)}
              travado={travado}
            />
          </Suspense>
          {pronto && (
      <section className="cartao" aria-labelledby="t-dados">
        <div className="cartao-cab"><h2 id="t-dados" style={{ margin: 0 }}>Dados da nota</h2><span className="suave">Tudo pode ser ajustado antes de emitir.</span></div>
        <Formulario
          key={JSON.stringify(p)}
          acao={salvarNota}
          className="grade"
          id="form-nota"
          lateralEm="resumo-acoes"
          lateral={
            <>
              <button type="submit" form="form-nota" name="acao" value="emitir">Emitir</button>
              <button type="submit" form="form-nota" name="acao" value="rascunho" className="secundario">Salvar rascunho</button>
            </>
          }
          botao={
            <>
              <button type="submit" name="acao" value="emitir">Emitir</button>
              <button type="submit" name="acao" value="rascunho" className="secundario">Salvar rascunho</button>
            </>
          }
        >
          {v.id && <input type="hidden" name="id" value={v.id} />}
          <input type="hidden" name="origem" value={origem} />
          {v.documento_origem_id && <input type="hidden" name="documento_origem_id" value={v.documento_origem_id} />}
          <input type="hidden" name="empresa_id" value={emp?.id ?? ""} />
          <label>Tomador
            <select name="tomador_tipo" defaultValue={v.tomador_tipo ?? "CPF"}><option value="CPF">CPF</option><option value="CNPJ">CNPJ</option></select>
          </label>
          <label>CPF/CNPJ<CampoCnpj name="tomador_documento" defaultValue={v.tomador_documento} required tipo="tomador_tipo" municipio="tomador_cod_municipio"
            campos={{ razao_social: "tomador_nome", email: "tomador_email", cep: "tomador_cep", cod_municipio: "tomador_cod_municipio", logradouro: "tomador_logradouro", numero: "tomador_numero", complemento: "tomador_complemento", bairro: "tomador_bairro" }} /></label>
          <label className="largo">Nome do tomador<input name="tomador_nome" defaultValue={v.tomador_nome} required /></label>
          <label>E-mail<input name="tomador_email" type="email" defaultValue={v.tomador_email} /></label>
          <label>CEP<input name="tomador_cep" defaultValue={v.tomador_cep} /></label>
          <label>Município do tomador<CampoMunicipio name="tomador_cod_municipio" codigo={v.tomador_cod_municipio} /></label>
          <label>Logradouro<input name="tomador_logradouro" defaultValue={v.tomador_logradouro} /></label>
          <label>Número<input name="tomador_numero" defaultValue={v.tomador_numero} /></label>
          <label>Complemento<input name="tomador_complemento" defaultValue={v.tomador_complemento} /></label>
          <label>Bairro<input name="tomador_bairro" defaultValue={v.tomador_bairro} /></label>
          <CamposServico codigo={v.codigo_tributacao_nacional} nbs={v.codigo_nbs} obra={obra} ibscbsNota={ibscbs} />
          <label>Município da prestação<CampoMunicipio name="cod_municipio_prestacao" codigo={v.cod_municipio_prestacao || munPadrao} required /></label>
          <label className="largo">Descrição do serviço<textarea name="descricao" defaultValue={v.descricao} required maxLength={2000} /></label>
          <label>Valor (R$)<input name="valor" defaultValue={v.valor?.replace(".", ",")} required inputMode="decimal" /></label>
          <label>Competência<input name="competencia" type="month" defaultValue={v.competencia} required /></label>
          <label>Desconto incondicional (R$)<input name="desconto_incondicionado" defaultValue={v.desconto_incondicionado} inputMode="decimal" placeholder="0,00" title="Desconto dado na hora, sem condição. Diminui a base do ISS e das retenções." /></label>
          <label>Desconto condicional (R$)<input name="desconto_condicionado" defaultValue={v.desconto_condicionado} inputMode="decimal" placeholder="0,00" title="Desconto que depende de uma condição (ex.: pagar até o vencimento). Não muda a base do ISS." /></label>
          {avisoCompetencia && <p className="suave largo" style={{ margin: 0 }}>Competência antes de 11/2026: {avisoCompetencia}</p>}
          {issFixo ? (
            <p className="msg alerta largo" style={{ margin: 0 }}>ISS fixo (sociedade de profissionais): o ISS não é calculado nesta nota e o tomador não retém ISS.</p>
          ) : (
            <>
              <label>ISS retido pelo tomador<input name="iss_retido" type="checkbox" defaultChecked={retido} /></label>
              <label>Alíquota ISS (%) se retido<input name="aliquota_iss" defaultValue={v.aliquota_iss} inputMode="decimal" /></label>
            </>
          )}
          <fieldset className="largo grade" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="suave">Retenções federais pelo tomador (%) · deixe vazio o que não for retido</legend>
            {TRIBUTOS_RETIDOS.map((t) => (
              <label key={t}>{ROTULO_RETENCAO[t]} (%)<input name={`ret_${t}`} defaultValue={v[`ret_${t}`]} inputMode="decimal" placeholder={`ex.: ${EXEMPLO_RETENCAO[t]}`} /></label>
            ))}
          </fieldset>
          {servicoId ? (
            <input type="hidden" name="servico_id" value={servicoId} />
          ) : (
            <label>Guardar este serviço nos cadastros<input name="guardar_servico" type="checkbox" defaultChecked={!v.id} /></label>
          )}
          {p.substitui && (
            <>
              <input type="hidden" name="nota_substituida_id" value={p.substitui} />
              <label>Motivo da substituição
                <select name="codigo_motivo_substituicao" defaultValue="99" required>
                  <option value="01">01 · Desenquadramento do Simples</option>
                  <option value="02">02 · Enquadramento no Simples</option>
                  <option value="03">03 · Inclusão retroativa de imunidade/isenção</option>
                  <option value="04">04 · Exclusão retroativa de imunidade/isenção</option>
                  <option value="05">05 · Rejeição pelo tomador</option>
                  <option value="99">99 · Outros</option>
                </select>
              </label>
              <label className="largo">Explique o motivo (mínimo 15 caracteres)<input name="motivo_substituicao" minLength={15} maxLength={255} required /></label>
            </>
          )}
        </Formulario>
      </section>
          )}
        </div>
        <aside className="cartao resumo" aria-labelledby="t-resumo">
          <h2 id="t-resumo" style={{ margin: 0 }}>Resumo</h2>
          <div className="total">{v.valor ? reais(v.valor) : "R$ 0,00"}</div>
          <div className="linha"><span className="suave">Empresa</span><span>{emp?.razao_social ?? "—"}</span></div>
          <div className="linha"><span className="suave">Tomador</span><span>{tomadorEsc?.novo ? "novo" : (tomadorEsc?.titulo ?? "—")}</span></div>
          <div className="linha"><span className="suave">Serviço</span><span>{servicoEsc?.novo ? "novo" : (servicoEsc?.codigo || servicoEsc?.titulo || "—")}</span></div>
          <div className="linha"><span className="suave">ISS</span><span>{issFixo ? "fixo (sociedade de profissionais)" : retido ? "retido pelo tomador" : "no DAS"}</span></div>
          {v.desconto_incondicionado && <div className="linha"><span className="suave">Desconto incondicional</span><span>{reais(dinheiro(v.desconto_incondicionado))}</span></div>}
          {v.desconto_condicionado && <div className="linha"><span className="suave">Desconto condicional</span><span>{reais(dinheiro(v.desconto_condicionado))}</span></div>}
          <div className="linha"><span className="suave">Valor líquido</span><span>{liquido ? reais(liquido) : "—"}</span></div>
          <p className="msg alerta" style={{ margin: 0, fontSize: 13 }} hidden={pronto}>Falta escolher {falta}.</p>
          <div id="resumo-acoes" hidden={!pronto} />
        </aside>
      </div>
      {novoTomador && p.empresa && (
        <Janela titulo="Novo tomador" fechar={voltarNota}>
          <Formulario acao={salvarTomador} className="grade"
            botao={<><button type="submit">Cadastrar e voltar para a nota</button><Link className="botao secundario" href={voltarNota} replace scroll={false}>Cancelar</Link></>}>
            <input type="hidden" name="empresa_id" value={p.empresa} />
            <input type="hidden" name="voltar" value={voltarNota} />
            <CamposTomador e={novoTomador} buscarAoAbrir />
          </Formulario>
        </Janela>
      )}
    </>
  );
}
