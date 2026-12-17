import { CamposTributosAproximados, OpcoesRegime } from "@/components/campos-regime";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CampoCnpj } from "@/components/campo-cnpj";
import { CampoMunicipio } from "@/components/campo-municipio";
import { CamposIbsCbsEmpresa } from "@/components/campos-ibscbs-empresa";
import { Formulario } from "@/components/formulario";
import { podeGerirEmpresas } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { procuradoresAtivos } from "@/lib/empresa/procuradores";
import { documento } from "@/lib/formato";
import { supabaseServidor } from "@/lib/supabase/server";
import { salvarEmpresa } from "../actions";
import { CadastroPeloCertificado } from "../cadastro-certificado";
import { CertificadoNoCadastro } from "../certificado-no-cadastro";

/** Cadastro de empresa nova (só escritório): pelo certificado A1 ou à mão. */
export default async function NovaEmpresa() {
  const perfil = await perfilAtual();
  if (!podeGerirEmpresas(perfil)) redirect("/empresas");
  // certificados de procurador da conta (0027), só os de emitir nota (sem o do contador do 0033)
  const procuradores = (await procuradoresAtivos(await supabaseServidor())).map((p) => ({
    id: p.id,
    rotulo: `Procurador: ${p.apelido ? `${p.apelido} · ` : ""}${p.titular} (${documento(p.cnpj_titular ?? p.cpf_titular)}) · válido até ${new Date(p.valido_ate).toLocaleDateString("pt-BR")}`,
  }));
  return (
    <>
      <div className="cab">
        <div><h1>Cadastrar empresa</h1><p>Pelo certificado A1 (mais rápido) ou digitando os dados.</p></div>
        <div className="acoes"><Link className="botao secundario" href="/empresas">Voltar para Empresas</Link></div>
      </div>

      <h2>Cadastrar pelo certificado</h2>
      <p className="suave">Envie o A1 (.pfx) da empresa. CNPJ e razão social saem do certificado; município e regime vêm da consulta pública do CNPJ. Você confere antes de gravar, e o certificado já fica guardado.</p>
      <div className="cartao">
        <CadastroPeloCertificado />
      </div>
      <h2>Cadastrar à mão</h2>
      <p className="suave">Use quando a empresa vai emitir com o certificado do escritório (procurador) ou do responsável legal. No fim do formulário, escolha o certificado que vai emitir e buscar as notas no ADN.</p>
      <div className="cartao">
        <Formulario acao={salvarEmpresa} className="grade" botao={<button type="submit">Cadastrar</button>}>
          <label>CNPJ<CampoCnpj name="cnpj" required municipio="cod_municipio"
            campos={{ razao_social: "razao_social", nome_fantasia: "nome_fantasia", regime: "regime", cod_municipio: "cod_municipio", email: "email", telefone: "telefone" }} /></label>
          <label className="largo">Razão social<input name="razao_social" required /></label>
          <label>Nome fantasia<input name="nome_fantasia" /></label>
          <label>Regime
            <select name="regime" required defaultValue="ME">
              <OpcoesRegime />
            </select>
          </label>
          <label>Município<CampoMunicipio name="cod_municipio" required /></label>
          <label>Inscrição municipal<input name="inscricao_municipal" /></label>
          <label>E-mail<input name="email" type="email" /></label>
          <label>Telefone<input name="telefone" /></label>
          <label>Série da DPS<input name="serie_dps" defaultValue="900" pattern="\d{1,5}" /></label>
          <label>Alíquota do Simples (%)<input name="aliquota_simples" inputMode="decimal" placeholder="ex.: 6,00" defaultValue="" /><span className="suave">ME/EPP: vai na nota como percentual aproximado de tributos.</span></label>
          <CamposTributosAproximados />
            <label>Regime do ISS<select name="regime_iss" defaultValue="normal"><option value="normal">Normal (ISS pela alíquota, no DAS ou retido)</option><option value="sociedade_profissionais">ISS fixo · sociedade de profissionais</option></select><span className="suave">ISS fixo: a nota sai sem alíquota e sem ISS retido.</span></label>
            <label>Atividade de locação (notas de aluguel)<input name="locacao_imoveis" type="checkbox" /><span className="suave">Mostra Imóveis no menu e a nota de aluguel (sem ISS, IBS/CBS com redução de 70%).</span></label>
            <CamposIbsCbsEmpresa />
            <CertificadoNoCadastro procuradores={procuradores} />
        </Formulario>
      </div>
            </>
  );
}
