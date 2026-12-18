import { rotuloRegime } from "@/lib/empresa/regime";
import { CamposTributosAproximados, OpcoesRegime } from "@/components/campos-regime";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CampoMunicipio } from "@/components/campo-municipio";
import { CamposIbsCbsEmpresa } from "@/components/campos-ibscbs-empresa";
import { Formulario } from "@/components/formulario";
import { eEscritorio, podeCriarUsuario, temModulo } from "@/lib/auth/permissoes";
import { infoModulo } from "@/lib/modulos";
import { perfilAtual } from "@/lib/auth/sessao";
import { diasParaVencer } from "@/lib/crypto/pfx";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServidor } from "@/lib/supabase/server";
import { documento } from "@/lib/formato";
import { alterarAssinaturaAutomatica } from "../../relatorios/assinados/actions";
import { alterarAtivaEmpresa, alterarModuloEmpresa, criarUsuario, enviarCertificado, reenviarLinkUsuario, enviarLogo, escolherCertificado, excluirEmpresa, removerLogo, responderTroca, retomarEmpresa, salvarEmpresa } from "../actions";
import { dataBR } from "@/lib/empresa/troca";

export default async function Empresa({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const perfil = await perfilAtual();
  const db = await supabaseServidor();
  const { data: e } = await db.from("empresa").select("*").eq("id", id).maybeSingle();
  if (!e) notFound();
  const escritorio = eEscritorio(perfil);
  // AT-011: só metadados do certificado (a coluna do arquivo e da senha não é legível pela tela)
  const { data: cert } = await db.from("certificado").select("titular, cnpj_titular, cpf_titular, tipo, valido_ate, enviado_em").eq("empresa_id", id).eq("ativo", true).maybeSingle();
  // certificados de procurador da conta (0027): um certificado do escritório para várias empresas
  const { data: procuradores } = escritorio
    ? await db.from("certificado_conta").select("id, apelido, titular, cnpj_titular, cpf_titular, valido_ate").eq("ativo", true).eq("finalidade", "procurador").order("titular")
    : { data: [] };
  const usaProcurador = e.certificado_uso === "procurador";
  const proc = usaProcurador ? (procuradores ?? []).find((p) => p.id === e.certificado_conta_id) ?? null : null;
  const { data: usuarios } = await db.from("perfil_usuario").select("usuario_id, nome, email, papel, ativo").eq("empresa_id", id).order("nome");
  // prévia da logo: link assinado curto (o bucket é privado)
  const logoUrl = escritorio && e.logo_path
    ? (await supabaseAdmin().storage.from("documentos").createSignedUrl(String(e.logo_path), 600)).data?.signedUrl ?? null
    : null;
  const emUso = usaProcurador ? proc : cert;
  const dias = emUso ? diasParaVencer(new Date(emUso.valido_ate)) : null;
  const docCert = (k: { cnpj_titular: string | null; cpf_titular: string | null }) =>
    k.cnpj_titular ? `CNPJ ${documento(k.cnpj_titular)}` : k.cpf_titular ? `CPF ${documento(k.cpf_titular)}` : "";
  // RAD e DAS que a conta tem: o escritório liga empresa por empresa (0029)
  const extras = escritorio ? (["rad", "das"] as const).filter((m) => temModulo(perfil, m)) : [];
  const { data: ligados } = extras.length ? await db.from("empresa_modulo").select("modulo, ligado").eq("empresa_id", id) : { data: [] };
  // troca de escritório (0037): pedidos abertos em que esta empresa sai (origem) ou entra (destino)
  const { data: trocas } = escritorio
    ? await db.from("troca_escritorio").select("id, empresa_origem_id, empresa_destino_id, situacao, pedido_em, prazo_em")
        .or(`empresa_origem_id.eq.${id},empresa_destino_id.eq.${id}`).in("situacao", ["pendente", "contestada", "aguardando_dono"])
    : { data: [] };
  const saindo = (trocas ?? []).filter((t) => t.empresa_origem_id === id);
  const entrando = (trocas ?? []).filter((t) => t.empresa_destino_id === id);
  const { count: notas } = escritorio ? await db.from("nota").select("id", { count: "exact", head: true }).eq("empresa_id", id) : { count: 0 };
  return (
    <>
      <div className="cab">
        <div>
          <h1>{e.razao_social}</h1>
          <p>CNPJ {documento(e.cnpj)} · {rotuloRegime(e.regime)}{e.ativa ? "" : " · desativada"}</p>
        </div>
        {e.ativa && (temModulo(perfil, "emissor")
          ? <div className="acoes">{escritorio ? <a className="botao" href={`/api/empresa-atual?id=${id}&para=/painel`}>Abrir painel da empresa</a> : <Link className="botao" href="/painel">Painel</Link>}</div>
          : <div className="acoes">
              <a className="botao" href={escritorio ? `/api/empresa-atual?id=${id}&para=/importar` : "/importar"}>Buscar no ADN</a>
              <a className="botao secundario" href={escritorio ? `/api/empresa-atual?id=${id}&para=/baixar` : "/baixar"}>Baixar em lote</a>
            </div>)}
      </div>
      {!e.ativa && <div className="msg alerta">Esta empresa está desativada: não aparece nas listas nem no menu, e a busca no ADN não roda para ela.</div>}
      {e.emissao_encerrada_em && (
        <div className="msg alerta">{e.emissao_encerrada_motivo ?? "A emissão desta empresa foi encerrada neste escritório."} Vocês continuam vendo e baixando as notas antigas, mas não emitem nem buscam notas novas no ADN por aqui.</div>
      )}
      {saindo.map((t) => (
        <div key={t.id} className="msg alerta">
          {t.situacao === "pendente" ? (
            <>
              <strong>Outro escritório do TEU EMISSOR cadastrou esta empresa e pediu para assumir a emissão</strong> em {dataBR(t.pedido_em)}.
              Se vocês não responderem até {dataBR(t.prazo_em)}, a emissão aqui será encerrada (as notas antigas continuam aqui).
              <div className="acoes" style={{ marginTop: 8 }}>
                <Formulario acao={responderTroca} className="em-linha" botao={<button type="submit">Desativar emissão aqui</button>}>
                  <input type="hidden" name="troca_id" value={t.id} />
                  <input type="hidden" name="resposta" value="liberar" />
                </Formulario>
                <Formulario acao={responderTroca} className="em-linha" botao={<button type="submit" className="secundario">Contestar</button>}>
                  <input type="hidden" name="troca_id" value={t.id} />
                  <input type="hidden" name="resposta" value="contestar" />
                </Formulario>
              </div>
            </>
          ) : (
            <>Outro escritório pediu para assumir a emissão desta empresa. O suporte do TEU EMISSOR está decidindo; até lá, nada muda.</>
          )}
        </div>
      ))}
      {entrando.map((t) => (
        <div key={t.id} className="msg alerta">
          {t.situacao === "pendente" ? (
            <>Esta empresa já está em uso por outro escritório no TEU EMISSOR. Avisamos esse escritório em {dataBR(t.pedido_em)}: se ele não responder até {dataBR(t.prazo_em)}, a emissão fica só com vocês (com o certificado da própria empresa; com certificado de procurador, o suporte do TEU EMISSOR confirma). Até lá, vocês já podem emitir; o sistema não repete número de DPS.</>
          ) : (
            <>Esta empresa já está em uso por outro escritório no TEU EMISSOR. O suporte do TEU EMISSOR está decidindo com qual escritório a emissão fica; até lá, vocês já podem emitir.</>
          )}
        </div>
      ))}
      {e.pausada && (
        <div className="msg alerta">
          Emissão pausada: {e.motivo_pausa}
          {escritorio && (
            <form action={retomarEmpresa} style={{ marginTop: 8 }}>
              <input type="hidden" name="empresa_id" value={id} />
              <button type="submit">Retomar emissão</button>
            </form>
          )}
        </div>
      )}
      <h2>Cadastro</h2>
      <div className="cartao">
        {escritorio ? (
          <Formulario acao={salvarEmpresa} className="grade" botao={<button type="submit">Salvar</button>}>
            <input type="hidden" name="id" value={id} />
            <label>CNPJ<input name="cnpj" defaultValue={e.cnpj} required /></label>
            <label className="largo">Razão social<input name="razao_social" defaultValue={e.razao_social} required /></label>
            <label>Nome fantasia<input name="nome_fantasia" defaultValue={e.nome_fantasia ?? ""} /></label>
            <label>Regime
              <select name="regime" defaultValue={e.regime}>
                <OpcoesRegime />
              </select>
            </label>
            <label>Município<CampoMunicipio name="cod_municipio" codigo={e.cod_municipio} required /></label>
            <label>Inscrição municipal<input name="inscricao_municipal" defaultValue={e.inscricao_municipal ?? ""} /></label>
            <label>E-mail<input name="email" defaultValue={e.email ?? ""} /></label>
            <label>Telefone<input name="telefone" defaultValue={e.telefone ?? ""} /></label>
            <label>Série da DPS<input name="serie_dps" defaultValue={e.serie_dps} /></label>
            <label className="so-simples">Alíquota do Simples (%)<input name="aliquota_simples" inputMode="decimal" placeholder="ex.: 6,00" defaultValue={e.aliquota_simples ?? ""} /><span className="suave">ME/EPP: vai na nota como percentual aproximado de tributos.</span></label>
            <CamposTributosAproximados fed={e.p_trib_fed} est={e.p_trib_est} mun={e.p_trib_mun} />
            <label>Regime do ISS<select name="regime_iss" defaultValue={e.regime_iss ?? "normal"}><option value="normal">Normal (ISS pela alíquota, no DAS ou retido)</option><option value="sociedade_profissionais">ISS fixo · sociedade de profissionais</option></select><span className="suave">ISS fixo: a nota sai sem alíquota e sem ISS retido.</span></label>
            <CamposIbsCbsEmpresa regime={e.regime_ibscbs_sn} cativSn={e.cativ_sn} />
          </Formulario>
        ) : (
          <p>{e.cnpj} · {rotuloRegime(e.regime)} · município {e.cod_municipio}</p>
        )}
      </div>

      <h2>Certificado para emitir</h2>
      <div className="cartao">
        {emUso ? (
          <p className={dias !== null && dias <= 30 ? "msg alerta" : ""}>
            Emite com {usaProcurador ? "o certificado do procurador" : cert?.tipo === "responsavel" ? "o certificado do responsável legal" : "o certificado da empresa"}:{" "}
            <strong>{emUso.titular}</strong> {docCert(emUso) && `(${docCert(emUso)})`} · válido até {new Date(emUso.valido_ate).toLocaleDateString("pt-BR")} ({dias} dias)
          </p>
        ) : (
          <p className="msg alerta">{usaProcurador ? "O certificado do procurador escolhido não está mais ativo: a emissão desta empresa fica parada." : "Sem certificado: a emissão desta empresa fica parada."}</p>
        )}
        {escritorio && (
          <>
            <Formulario acao={escolherCertificado} className="grade" botao={<button type="submit">Usar este certificado</button>}>
              <input type="hidden" name="empresa_id" value={id} />
              <label className="largo">Emitir, cancelar e buscar no ADN com
                <select name="certificado" defaultValue={usaProcurador ? String(e.certificado_conta_id) : "proprio"}>
                  <option value="proprio">{cert ? `Certificado próprio: ${cert.titular}${cert.tipo === "responsavel" ? " (responsável legal)" : ""}` : "Certificado próprio (ainda não enviado)"}</option>
                  {(procuradores ?? []).map((p) => (
                    <option key={p.id} value={p.id}>Procurador: {p.apelido ? `${p.apelido} · ` : ""}{p.titular} ({docCert(p)})</option>
                  ))}
                </select>
                <span className="suave">
                  Procurador: o certificado do escritório (ou de outra pessoa) com procuração eletrônica desta empresa para o serviço NFS-e no Portal da Receita.{" "}
                  <Link href="/empresas/procuradores">Certificados de procurador</Link>
                </span>
              </label>
            </Formulario>
            <h3>Enviar certificado próprio</h3>
            <Formulario acao={enviarCertificado} className="grade" botao={<button type="submit">Enviar certificado</button>}>
              <input type="hidden" name="empresa_id" value={id} />
              <label className="largo">De quem é o certificado
                <select name="tipo" defaultValue={cert?.tipo ?? "empresa"}>
                  <option value="empresa">Da própria empresa (e-CNPJ)</option>
                  <option value="responsavel">Do responsável legal ou sócio (e-CPF)</option>
                </select>
                <span className="suave">Responsável legal não precisa de procuração: basta constar no cadastro do CNPJ da empresa na Receita. O e-CNPJ da matriz também serve para as filiais (mesma raiz de CNPJ).</span>
              </label>
              <label>Arquivo .pfx<input name="arquivo" type="file" accept=".pfx,.p12" required /></label>
              <label>Senha<input name="senha" type="password" autoComplete="off" required /></label>
            </Formulario>
          </>
        )}
      </div>

      {escritorio && (
        <>
          <h2>Logo no PDF da nota</h2>
          <div className="cartao">
            {logoUrl ? (
              <p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={logoUrl} alt="Logo da empresa" style={{ maxHeight: 60, maxWidth: 240, display: "block", marginBottom: 6 }} />
                <span className="suave">Sai no cabeçalho do PDF, ao lado da logomarca da NFS-e.</span>
              </p>
            ) : (
              <p className="suave">Sem logo: o PDF sai só com a logomarca colorida da NFS-e.</p>
            )}
            <Formulario acao={enviarLogo} className="grade" botao={<button type="submit">{e.logo_path ? "Trocar logo" : "Enviar logo"}</button>}>
              <input type="hidden" name="empresa_id" value={id} />
              <label>Imagem (PNG ou JPG, até 500 KB)<input name="arquivo" type="file" accept="image/png,image/jpeg" required /><span className="suave">De preferência horizontal e com fundo transparente.</span></label>
            </Formulario>
            {e.logo_path && (
              <Formulario acao={removerLogo} botao={<button type="submit" className="secundario">Tirar logo</button>}>
                <input type="hidden" name="empresa_id" value={id} />
              </Formulario>
            )}
          </div>
        </>
      )}

      {extras.length > 0 && (
        <>
          <h2>Módulos desta empresa</h2>
          <div className="cartao">
            <p className="suave">O emissor vale para todas as empresas. Os outros módulos da sua conta são ligados aqui, só nas empresas que vão usar.</p>
            {extras.map((m) => {
              const ligado = (ligados ?? []).some((x) => x.modulo === m && x.ligado);
              return (
                <div key={m} className="cartao-cab" style={{ marginBottom: 0 }}>
                  <span><strong>{infoModulo(m).nome}</strong> <span className={`selo ${ligado ? "autorizada" : ""}`}>{ligado ? "Ligado" : "Desligado"}</span></span>
                  <Formulario acao={alterarModuloEmpresa} className="em-linha" botao={<button type="submit" className="mini secundario">{ligado ? "Desligar" : "Ligar"}</button>}>
                    <input type="hidden" name="empresa_id" value={id} />
                    <input type="hidden" name="modulo" value={m} />
                    <input type="hidden" name="ligado" value={ligado ? "false" : "true"} />
                  </Formulario>
                </div>
              );
            })}
          </div>
        </>
      )}

      {escritorio && (
        <>
          <h2>Faturamento assinado</h2>
          <div className="cartao">
            <div className="cartao-cab" style={{ marginBottom: 0 }}>
              <span>
                <strong>Liberar automaticamente</strong>{" "}
                <span className={`selo ${e.faturamento_assinado_auto ? "autorizada" : ""}`}>{e.faturamento_assinado_auto ? "Ligado" : "Desligado"}</span>
                <span className="suave" style={{ display: "block" }}>
                  {e.faturamento_assinado_auto
                    ? "Quando o cliente pede o faturamento assinado, o PDF já sai com as assinaturas da empresa e do contador, sem passar pela fila."
                    : "Os pedidos de faturamento assinado do cliente esperam a aprovação do escritório em Relatórios › Faturamento assinado."}
                </span>
              </span>
              <Formulario acao={alterarAssinaturaAutomatica} className="em-linha" botao={<button type="submit" className="mini secundario">{e.faturamento_assinado_auto ? "Desligar" : "Ligar"}</button>}>
                <input type="hidden" name="empresa" value={id} />
                <input type="hidden" name="ligado" value={e.faturamento_assinado_auto ? "nao" : "sim"} />
              </Formulario>
            </div>
          </div>
        </>
      )}

      <h2>Usuários da empresa</h2>
      <div className="tabela">
        <table>
          <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th></th></tr></thead>
          <tbody>{(usuarios ?? []).map((u) => (
            <tr key={u.usuario_id}>
              <td>{u.nome}</td><td>{u.email}</td><td>{u.papel.replace("_", " ")}{u.ativo ? "" : " (inativo)"}</td>
              <td>{u.ativo && podeCriarUsuario(perfil, id, u.papel) && (
                <Formulario acao={reenviarLinkUsuario} className="em-linha" botao={<button type="submit" className="mini secundario">Enviar link de senha</button>}>
                  <input type="hidden" name="usuario_id" value={u.usuario_id} />
                </Formulario>
              )}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {podeCriarUsuario(perfil, id, "cliente_usuario") && (
        <div className="cartao" style={{ marginTop: 12 }}>
          <Formulario acao={criarUsuario} className="grade" botao={<button type="submit">Criar usuário</button>}>
            <input type="hidden" name="empresa_id" value={id} />
            <label>Nome<input name="nome" required /></label>
            <label>E-mail<input name="email" type="email" required /></label>
            <label>Perfil
              <select name="papel" defaultValue="cliente_usuario">
                <option value="cliente_usuario">Usuário (emite)</option>
                <option value="cliente_admin">Administrador (emite, cancela, cria usuários)</option>
              </select>
            </label>
          </Formulario>
        </div>
      )}

      {escritorio && (
        <>
          <h2>Desativar ou excluir</h2>
          <div className="cartao zona-perigo">
            <div>
              <strong>{e.ativa ? "Desativar empresa" : "Reativar empresa"}</strong>
              <p className="suave">{e.ativa
                ? "Ela sai da lista de empresas, do menu e da busca automática no ADN. Notas, tomadores, serviços e certificado ficam guardados, e dá para reativar depois."
                : "Ela volta para a lista de empresas e para a busca automática no ADN."}</p>
              <Formulario acao={alterarAtivaEmpresa} botao={<button type="submit" className="secundario">{e.ativa ? "Desativar empresa" : "Reativar empresa"}</button>}>
                <input type="hidden" name="empresa_id" value={id} />
                <input type="hidden" name="ativa" value={e.ativa ? "false" : "true"} />
              </Formulario>
            </div>
            <div>
              <strong>Excluir de vez</strong>
              {(notas ?? 0) > 0 ? (
                <p className="suave">Esta empresa tem {notas} {notas === 1 ? "nota" : "notas"}. Nota fiscal fica guardada por lei, então a empresa não pode ser excluída; use Desativar.</p>
              ) : (
                <>
                  <p className="suave">Só para empresa cadastrada por engano, sem notas, importações nem usuários. Apaga o cadastro, o certificado, os tomadores e os serviços. Não tem como desfazer.</p>
                  <Formulario acao={excluirEmpresa} className="grade" botao={<button type="submit" className="perigo">Excluir empresa</button>}>
                    <input type="hidden" name="empresa_id" value={id} />
                    <label>Digite o CNPJ para confirmar<input name="confirmacao" required autoComplete="off" placeholder={documento(e.cnpj)} /></label>
                  </Formulario>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
