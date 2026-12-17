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
import { avisoCompetenciaAnterior } from "@/lib/nfse/regra-municipio";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { reais } from "@/lib/money";
import { codigoServico, documento } from "@/lib/formato";
import { supabaseServidor } from "@/lib/supabase/server";
import { calcularNota, EXEMPLO_RETENCAO, lerPercentual, percentuaisDaLinha, ROTULO_RETENCAO, TRIBUTOS_RETIDOS, type PercentuaisRetencao } from "@/lib/nfse/retencoes";
import { salvarNota } from "../actions";
import { CCLASSTRIB_LOCACAO, CINDOP_LOCACAO, CST_LOCACAO, descricaoPadrao, nbsDoImovel, parcelasDoForm, previaLocacao, ROTULO_CODIGO_LOCACAO, valorDaParcela, type CodigoLocacao, type DadosLocacao } from "@/lib/locacao/locacao";
import { pisCofinsProprio } from "@/lib/empresa/regime";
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
    return calcularNota({ valorServico: v.valor, issRetido: retido, aliquotaIss: retido ? v.aliquota_iss : null, pct }).valorLiquido;
  } catch {
    return null;
  }
}

type Valores = Partial<Record<string, string>>;

const virgula = (x: unknown) => (x == null ? "" : String(x).replace(".", ","));
const pctTela = (x: string) => `${Number(x).toLocaleString("pt-BR", { maximumFractionDigits: 3 })}%`;

/** Dia do vencimento dentro do mês da competência (dia 31 em mês de 30 dias vira o último dia). */
function vencimentoNaCompetencia(competencia: string, dia: number): string {
  const [ano, mes] = competencia.split("-").map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${competencia}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

/** nota.locacao → campos loc_* da tela. */
function camposLocacao(l: DadosLocacao): Valores {
  return {
    loc_copropriedade: virgula(l.copropriedade),
    loc_vencimento: l.vencimento ?? "",
    loc_desconto: virgula(l.descontoIncondicionado),
    loc_iptu: virgula(valorDaParcela(l.parcelas, "01")),
    loc_emolumentos: virgula(valorDaParcela(l.parcelas, "02")),
    loc_condominio: virgula(valorDaParcela(l.parcelas, "03")),
    loc_redutor_social: virgula(valorDaParcela(l.parcelas, "04")),
    loc_outras_valor: virgula(valorDaParcela(l.parcelas, "99")),
    loc_outras_descricao: l.parcelas.find((x) => x.tipo === "99")?.descricao ?? "",
  };
}

/** Prévia da base e do IBS/CBS com os valores que abriram a tela (estimativa; a Sefin calcula). */
function previaDaTela(v: Valores, regime: string | null) {
  try {
    if (!v.valor) return null;
    const competencia = `${v.competencia ?? competenciaAtual().slice(0, 7)}-01`;
    const l: DadosLocacao = {
      residencial: v.codigo_nbs === "110021000",
      codMunicipio: v.cod_municipio_prestacao ?? "",
      copropriedade: (v.loc_copropriedade || "100").replace(",", "."),
      valorTotal: v.valor,
      descontoIncondicionado: v.loc_desconto || null,
      parcelas: parcelasDoForm({ iptu: v.loc_iptu || null, emolumentos: v.loc_emolumentos || null, condominio: v.loc_condominio || null, redutorSocial: v.loc_redutor_social || null, outrasValor: v.loc_outras_valor || null }),
    };
    return previaLocacao(l, competencia, pisCofinsProprio(regime, competencia));
  } catch {
    return null;
  }
}

/** Nota avulsa, a partir de nota anterior (?modelo=<nota>), de XML importado (?documento=<doc>) ou substituição (?substitui=<nota>). */
export default async function NovaNota({ searchParams }: { searchParams: Promise<{ empresa?: string; imovel?: string; modelo?: string; documento?: string; substitui?: string; editar?: string; tomador?: string; servico?: string; tdoc?: string; tnome?: string; scod?: string; sdesc?: string }> }) {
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
  let origem: "avulsa" | "modelo" = "avulsa";
  let titulo = "Nova nota";

  // nota de aluguel (0041): o imóvel faz as vezes do serviço; com o inquilino de costume, também do tomador
  let imovelId: string | undefined;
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
        ...retencoesTela(n),
      };
      retido = Boolean(n.iss_retido);
      if (n.locacao && n.imovel_id) {
        const l = n.locacao as DadosLocacao;
        imovelId = String(n.imovel_id);
        v = { ...v, ...camposLocacao(l), valor: l.valorTotal };
      }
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
          };
          retido = m.issRetido;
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
      const cod = String(sv.codigo_tributacao_nacional ?? "");
      servicoEsc = { titulo: sv.nome || String(sv.descricao).slice(0, 80), codigo: codigoServico(cod), detalhe: sv.valor_padrao != null ? `valor padrão ${reais(sv.valor_padrao)}` : "sem valor padrão, informe o valor", origem: sv.origem ?? undefined };
    }
  }
  // empresa com atividade de locação: só vira nota de aluguel quando escolhe o imóvel (?imovel=); o tomador inquilino
  // só faz o imóvel dele aparecer em destaque (a empresa pode ter outras atividades e emitir nota comum para ele)
  const empAluga = p.empresa ? Boolean((await db.from("empresa").select("locacao_imoveis").eq("id", p.empresa).maybeSingle()).data?.locacao_imoveis) : false;
  const imoveisAtivos = empAluga && p.empresa && !deNota
    ? (((await db.from("imovel").select("id, apelido, tomador_id, residencial").eq("empresa_id", p.empresa).eq("ativo", true).order("apelido")).data ?? []) as { id: string; apelido: string; tomador_id: string | null; residencial: boolean }[])
    : [];
  const doTomador = p.tomador ? imoveisAtivos.filter((i) => i.tomador_id === p.tomador) : [];
  // ?imovel=nenhum (ou sem ?imovel): nota comum
  const imovelPedido = p.imovel === "nenhum" ? undefined : p.imovel;
  if (imovelPedido && p.empresa && !deNota) {
    const { data: im } = await db.from("imovel").select("*").eq("empresa_id", p.empresa).eq("id", imovelPedido).maybeSingle();
    if (im) {
      imovelId = String(im.id);
      const cod = String(im.codigo_tributacao_nacional);
      v = {
        ...v,
        empresa_id: p.empresa,
        codigo_tributacao_nacional: cod,
        codigo_nbs: nbsDoImovel(Boolean(im.residencial)),
        descricao: descricaoPadrao(cod, String(im.apelido), v.competencia ?? competenciaAtual().slice(0, 7)),
        cod_municipio_prestacao: String(im.cod_municipio),
        valor: im.valor_aluguel == null ? "" : String(im.valor_aluguel),
        loc_copropriedade: String(im.copropriedade ?? "100").replace(".", ","),
        loc_vencimento: im.dia_vencimento ? vencimentoNaCompetencia(v.competencia ?? competenciaAtual().slice(0, 7), Number(im.dia_vencimento)) : "",
        loc_iptu: virgula(im.iptu),
        loc_condominio: virgula(im.condominio),
        loc_emolumentos: virgula(im.emolumentos),
        loc_redutor_social: im.residencial ? virgula(im.redutor_social) : "",
        loc_outras_valor: virgula(im.outras_valor),
        loc_outras_descricao: im.outras_descricao ?? "",
      };
      retido = false;
      servicoEsc = { titulo: `Aluguel: ${String(im.apelido)}`, codigo: codigoServico(cod), detalhe: `${ROTULO_CODIGO_LOCACAO[cod as CodigoLocacao] ?? "Locação"} · ${im.residencial ? "residencial" : "não residencial"}` };
      // inquilino de costume, se o tomador ainda não foi escolhido
      if (!p.tomador && im.tomador_id) {
        const { data: t } = await db.from("tomador").select("*").eq("empresa_id", p.empresa).eq("id", im.tomador_id).maybeSingle();
        if (t) {
          v = {
            ...v,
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
          tomadorEsc = { titulo: t.nome, detalhe: `${t.tipo_documento} ${documento(t.documento)} · inquilino do imóvel`, origem: t.origem ?? undefined };
        }
      }
    }
  }
  const aluguel = Boolean(imovelId);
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
  const previa = aluguel ? previaDaTela(v, emp?.regime ?? null) : null;
  const travado = Boolean(deNota || p.documento);
  if (travado && v.tomador_nome) tomadorEsc = { titulo: v.tomador_nome, detalhe: `${v.tomador_tipo} ${documento(v.tomador_documento)}` };
  if (travado && v.descricao) servicoEsc = { titulo: v.descricao.slice(0, 80), codigo: codigoServico(v.codigo_tributacao_nacional) };
  // o formulário aparece quando os três passos estão resolvidos (ou quando a nota vem de outra)
  const pronto = Boolean(emp && (travado || (tomadorEsc && servicoEsc)));
  const falta = !emp ? "a empresa" : !tomadorEsc && !servicoEsc ? "o tomador e o serviço" : !tomadorEsc ? "o tomador" : "o serviço";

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
          {imoveisAtivos.length > 0 && !aluguel && (
            <section className="cartao" aria-labelledby="t-aluguel">
              <h2 id="t-aluguel" style={{ margin: 0 }}>Nota de aluguel</h2>
              <p className="suave" style={{ marginTop: 4 }}>{doTomador.length > 0
                ? "Este tomador é inquilino de imóvel da empresa. Se a nota for do aluguel, clique no imóvel; se for de outro serviço, siga normalmente abaixo."
                : "Só se a nota for de aluguel: escolha o imóvel e o código 99.03, a NBS, os valores e o inquilino de costume vêm do cadastro. Para outro serviço, siga normalmente abaixo."}</p>
              <div className="acoes" style={{ flexWrap: "wrap" }}>
                {[...doTomador, ...imoveisAtivos.filter((i) => !doTomador.includes(i))].map((i) => <Link key={i.id} className={`botao mini ${doTomador.includes(i) ? "" : "secundario"}`} href={`/notas/nova?empresa=${p.empresa}&imovel=${i.id}${p.tomador ? `&tomador=${p.tomador}` : ""}`}>{doTomador.includes(i) ? `Aluguel: ${i.apelido}` : i.apelido}</Link>)}
              </div>
            </section>
          )}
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
          {aluguel ? (
            <>
              <input type="hidden" name="imovel_id" value={imovelId} />
              <input type="hidden" name="codigo_tributacao_nacional" value={v.codigo_tributacao_nacional} />
              <input type="hidden" name="codigo_nbs" value={v.codigo_nbs} />
              <p className="largo" style={{ margin: 0 }}><strong>Nota de aluguel</strong> · código {codigoServico(v.codigo_tributacao_nacional ?? "")} · NBS {v.codigo_nbs === "110021000" ? "1.1002.10.00 (residencial)" : "1.1002.20.00 (não residencial)"} · sem ISS · IBS/CBS: CST {CST_LOCACAO}, cClassTrib {CCLASSTRIB_LOCACAO} (redução de 70%), indicador da operação {CINDOP_LOCACAO}
                {!travado && <> · <Link href={`/notas/nova?empresa=${emp?.id ?? ""}&imovel=nenhum${p.tomador ? `&tomador=${p.tomador}` : ""}`}>não é aluguel</Link></>}</p>
            </>
          ) : (
            <CamposServico codigo={v.codigo_tributacao_nacional} nbs={v.codigo_nbs} />
          )}
          {aluguel ? <input type="hidden" name="cod_municipio_prestacao" value={v.cod_municipio_prestacao} /> : <label>Município da prestação<CampoMunicipio name="cod_municipio_prestacao" codigo={v.cod_municipio_prestacao || munPadrao} required /></label>}
          <label className="largo">Descrição do serviço<textarea name="descricao" defaultValue={v.descricao} required maxLength={2000} /></label>
          <label>{aluguel ? "Valor total cobrado (R$)" : "Valor (R$)"}<input name="valor" defaultValue={v.valor?.replace(".", ",")} required inputMode="decimal" />{aluguel && <span className="suave">Aluguel + IPTU, condomínio etc. que vêm juntos, sem tirar a parte de outro dono.</span>}</label>
          <label>Competência<input name="competencia" type="month" defaultValue={v.competencia} required /></label>
          {avisoCompetencia && <p className="suave largo" style={{ margin: 0 }}>Competência antes de 11/2026: {avisoCompetencia}</p>}
          {aluguel ? (
            <fieldset className="largo grade" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="suave">Aluguel · parcelas que vêm junto e saem da base do IBS/CBS</legend>
              <label>Copropriedade (%)<input name="loc_copropriedade" defaultValue={v.loc_copropriedade || "100"} inputMode="decimal" /></label>
              <label>Vencimento original<input name="loc_vencimento" type="date" defaultValue={v.loc_vencimento} /></label>
              <label>Desconto incondicionado (R$)<input name="loc_desconto" defaultValue={v.loc_desconto} inputMode="decimal" /></label>
              <label>IPTU incluso (R$)<input name="loc_iptu" defaultValue={v.loc_iptu} inputMode="decimal" /></label>
              <label>Condomínio incluso (R$)<input name="loc_condominio" defaultValue={v.loc_condominio} inputMode="decimal" /></label>
              <label>Emolumentos inclusos (R$)<input name="loc_emolumentos" defaultValue={v.loc_emolumentos} inputMode="decimal" /></label>
              {v.codigo_nbs === "110021000" && <label>Redutor social (R$)<input name="loc_redutor_social" defaultValue={v.loc_redutor_social} inputMode="decimal" /><span className="suave">R$ 600,00 por mês no residencial.</span></label>}
              <label>Outras parcelas inclusas (R$)<input name="loc_outras_valor" defaultValue={v.loc_outras_valor} inputMode="decimal" /></label>
              <label>Quais são as outras<input name="loc_outras_descricao" defaultValue={v.loc_outras_descricao} maxLength={150} /></label>
            </fieldset>
          ) : issFixo ? (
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
          {aluguel ? null : servicoId ? (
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
          <div className="linha"><span className="suave">ISS</span><span>{aluguel ? "não incide (aluguel)" : issFixo ? "fixo (sociedade de profissionais)" : retido ? "retido pelo tomador" : "no DAS"}</span></div>
          {previa && (
            <>
              <div className="linha"><span className="suave">Valor da nota (sua parte)</span><span>{reais(previa.valorServico)}</span></div>
              {previa.desconto !== "0.00" && <div className="linha"><span className="suave">(−) Desconto</span><span>{reais(previa.desconto)}</span></div>}
              <div className="linha"><span className="suave">(−) Parcelas fora da base</span><span>{reais(previa.parcelas)}</span></div>
              {previa.pisCofins !== "0.00" && <div className="linha"><span className="suave">(−) PIS/COFINS (até 2026)</span><span>{reais(previa.pisCofins)}</span></div>}
              <div className="linha"><strong>Base do IBS/CBS</strong><strong>{reais(previa.base)}</strong></div>
              {previa.aliquotas ? (
                <>
                  <div className="linha"><span className="suave">CBS {pctTela(previa.aliquotas.cbsEfetiva)} ({pctTela(previa.aliquotas.cbs)} − 70%)</span><span>{reais(previa.cbs)}</span></div>
                  <div className="linha"><span className="suave">IBS {pctTela(previa.aliquotas.ibsUfEfetiva)} est. + {pctTela(previa.aliquotas.ibsMunEfetiva)} mun.</span><span>{reais(previa.ibs)}</span></div>
                  <p className="suave" style={{ margin: 0, fontSize: 12 }}>{previa.aliquotas.teste ? "2026 é ano de teste: CBS 0,9% e IBS 0,1%, sem recolhimento." : "2027 e 2028: CBS 10,40% e IBS 0,05% + 0,05% (LC 214 arts. 344 e 347; Resolução do Senado 61/2026)."} Estimativa: o valor oficial a Receita calcula na nota. Prévia dos valores que abriram a tela.</p>
                </>
              ) : null}
            </>
          )}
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
