import Link from "next/link";
import { CampoMunicipio } from "@/components/campo-municipio";
import { EscolhaEmpresa } from "@/components/escolha-empresa";
import { Formulario } from "@/components/formulario";
import { Janela } from "@/components/janela";
import { perfilAtual } from "@/lib/auth/sessao";
import { empresaAtual } from "@/lib/empresa-atual";
import { rotuloRegime } from "@/lib/empresa/regime";
import { documento } from "@/lib/formato";
import { CODIGOS_LOCACAO, REDUTOR_SOCIAL_PADRAO, ROTULO_CODIGO_LOCACAO, type CodigoLocacao } from "@/lib/locacao/locacao";
import { reais } from "@/lib/money";
import { supabaseServidor } from "@/lib/supabase/server";
import { arquivarImovel, salvarImovel } from "./actions";

type Linha = Record<string, string | number | boolean | null>;
const s = (v: unknown) => (v == null ? "" : String(v));
const virgula = (v: unknown) => s(v).replace(".", ",");

/**
 * Imóveis da empresa que aluga, cede ou arrenda (nota de aluguel, código 99.03). Cada imóvel pode ter o inquilino
 * de costume: na Nova nota, escolher o imóvel já traz o inquilino, o código, a NBS e os valores.
 */
export default async function Imoveis({ searchParams }: { searchParams: Promise<{ editar?: string; novo?: string; arquivados?: string }> }) {
  const p = await searchParams;
  const perfil = await perfilAtual();
  const db = await supabaseServidor();
  const empresa = await empresaAtual(perfil);
  if (!empresa) {
    const { data: empresas } = await db.from("empresa").select("id, razao_social, cnpj, regime").eq("ativa", true).order("razao_social");
    return (
      <>
        <div className="cab"><div><h1>Imóveis</h1><p>Escolha a empresa. Cada empresa tem os seus imóveis.</p></div></div>
        <div className="cartao"><EscolhaEmpresa empresas={(empresas ?? []).map((x) => ({ id: x.id, titulo: x.razao_social, detalhe: `CNPJ ${documento(x.cnpj)} · ${rotuloRegime(x.regime)}` }))} para="/imoveis" /></div>
      </>
    );
  }
  const { data: emp } = await db.from("empresa").select("locacao_imoveis").eq("id", empresa.id).maybeSingle();
  const imoveis = ((await db.from("imovel").select("*, tomador:tomador(nome)").eq("empresa_id", empresa.id).eq("ativo", p.arquivados !== "1").order("apelido")).data ?? []) as Linha[];
  const { data: tomadores } = await db.from("tomador").select("id, nome, documento").eq("empresa_id", empresa.id).order("nome").limit(500);
  const edicao = p.editar ? (((await db.from("imovel").select("*").eq("empresa_id", empresa.id).eq("id", p.editar).maybeSingle()).data ?? null) as Linha | null) : null;
  const e: Linha = edicao ?? { residencial: true, copropriedade: 100, codigo_tributacao_nacional: "990301", redutor_social: REDUTOR_SOCIAL_PADRAO };
  const fechar = p.arquivados === "1" ? "/imoveis?arquivados=1" : "/imoveis";
  const janela = Boolean(edicao) || p.novo === "1";

  return (
    <>
      <div className="cab">
        <div>
          <h1>Imóveis</h1>
          <p>{empresa.razao_social} · {imoveis.length} {imoveis.length === 1 ? "imóvel" : "imóveis"}{p.arquivados === "1" ? " arquivados" : ""}</p>
        </div>
        <div className="acoes"><Link className="botao" href="/imoveis?novo=1" scroll={false}>+ Novo imóvel</Link></div>
      </div>
      {!emp?.locacao_imoveis && (
        <p className="msg alerta">Esta empresa ainda não está marcada como &quot;Atividade de locação&quot;. Marque no <Link href={`/empresas/${empresa.id}`}>cadastro da empresa</Link> para o item Imóveis ficar no menu.</p>
      )}
      <section className="cartao lista-cadastro">
        <div className="busca-linha">
          {p.arquivados === "1" ? <Link href="/imoveis" className="dir">Ver ativos</Link> : <Link href="/imoveis?arquivados=1" className="dir suave">Ver arquivados</Link>}
        </div>
        <div className="tabela sem-borda">
          <table>
            <thead><tr><th>Imóvel</th><th>Tipo</th><th>Inquilino</th><th className="num">Valor total</th><th><span className="so-leitor">Ações</span></th></tr></thead>
            <tbody>
              {imoveis.length === 0 && <tr><td colSpan={5} className="suave">Nenhum imóvel ainda. Use “+ Novo imóvel”.</td></tr>}
              {imoveis.map((i) => (
                <tr key={s(i.id)}>
                  <td>
                    <Link href={`/imoveis?editar=${s(i.id)}`} scroll={false} className="nome-link">{s(i.apelido)}</Link>
                    <span className="suave">{s(i.logradouro)}, {s(i.numero)}{i.complemento ? ` ${s(i.complemento)}` : ""}{i.cib ? ` · CIB ${s(i.cib)}` : ""}</span>
                  </td>
                  <td><span className="etiqueta">{i.residencial ? "Residencial" : "Não residencial"}</span> <span className="suave">{ROTULO_CODIGO_LOCACAO[s(i.codigo_tributacao_nacional) as CodigoLocacao]}</span></td>
                  <td>{s((i.tomador as unknown as { nome?: string } | null)?.nome) || <span className="suave">—</span>}</td>
                  <td className="num">{i.valor_aluguel == null ? <span className="suave">—</span> : reais(i.valor_aluguel as number)}</td>
                  <td className="num">
                    <span className="acoes" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                      <Link className="botao mini secundario" href={`/imoveis?editar=${s(i.id)}`} scroll={false}>Editar</Link>
                      {i.ativo && <Link className="botao mini" href={`/notas/nova?imovel=${s(i.id)}`}>Emitir</Link>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="suave rodape-lista">A nota de aluguel sai sem ISS e com o IBS/CBS reduzido em 70%. IPTU, condomínio, emolumentos e o redutor social (só residencial, R$ 600 por mês) saem da base do IBS/CBS.</p>
      </section>

      {janela && (
        <Janela titulo={edicao ? `Editar ${s(e.apelido)}` : "Novo imóvel"} fechar={fechar}>
          <Formulario key={s(e.id) || "novo"} acao={salvarImovel} className="grade" aoConcluir={fechar}
            botao={<><button type="submit">{edicao ? "Salvar" : "Cadastrar imóvel"}</button><Link className="botao secundario" href={fechar} replace scroll={false}>Cancelar</Link></>}>
            <input type="hidden" name="empresa_id" value={empresa.id} />
            {edicao && <input type="hidden" name="id" value={s(e.id)} />}
            <label className="largo">Nome curto (para achar na lista)<input name="apelido" defaultValue={s(e.apelido)} required maxLength={120} placeholder="ex.: Ap 302 Rua das Flores" /></label>
            <label>Operação
              <select name="codigo_tributacao_nacional" defaultValue={s(e.codigo_tributacao_nacional)}>
                {CODIGOS_LOCACAO.map((c) => <option key={c} value={c}>{c.slice(0, 2)}.{c.slice(2, 4)}.{c.slice(4)} · {ROTULO_CODIGO_LOCACAO[c]}</option>)}
              </select>
            </label>
            <label>Tipo do imóvel
              <select name="residencial" defaultValue={e.residencial ? "sim" : "nao"}>
                <option value="sim">Residencial (NBS 1.1002.10.00)</option>
                <option value="nao">Não residencial / comercial (NBS 1.1002.20.00)</option>
              </select>
            </label>
            <label className="largo">Inquilino de costume (opcional)
              <select name="tomador_id" defaultValue={s(e.tomador_id)}>
                <option value="">— nenhum —</option>
                {(tomadores ?? []).map((t) => <option key={t.id} value={t.id}>{t.nome} · {documento(t.documento)}</option>)}
              </select>
              <span className="suave">Cadastre o inquilino em Tomadores. Na nota, ele já vem preenchido.</span>
            </label>
            <label>Código CIB (Cadastro Imobiliário Brasileiro)<input name="cib" defaultValue={s(e.cib)} maxLength={8} placeholder="8 caracteres" /><span className="suave">Se não tiver, a nota vai com o endereço.</span></label>
            <label>Inscrição imobiliária (IPTU)<input name="inscricao_imobiliaria" defaultValue={s(e.inscricao_imobiliaria)} maxLength={30} /></label>
            <label>Município do imóvel<CampoMunicipio name="cod_municipio" codigo={s(e.cod_municipio)} required /></label>
            <label>CEP<input name="cep" defaultValue={s(e.cep)} required inputMode="numeric" /></label>
            <label className="largo">Rua<input name="logradouro" defaultValue={s(e.logradouro)} required /></label>
            <label>Número<input name="numero" defaultValue={s(e.numero)} required /></label>
            <label>Complemento<input name="complemento" defaultValue={s(e.complemento)} /></label>
            <label>Bairro<input name="bairro" defaultValue={s(e.bairro)} /></label>
            <label>Copropriedade (%)<input name="copropriedade" defaultValue={virgula(e.copropriedade)} inputMode="decimal" /><span className="suave">100% quando há um só dono.</span></label>
            <p className="suave largo" style={{ margin: 0 }}>Valores de costume da nota do mês (podem mudar na hora de emitir).</p>
            <label>Valor total cobrado (R$)<input name="valor_aluguel" defaultValue={virgula(e.valor_aluguel)} inputMode="decimal" /><span className="suave">Aluguel + IPTU, condomínio etc. que vêm juntos.</span></label>
            <label>Dia do vencimento<input name="dia_vencimento" defaultValue={s(e.dia_vencimento)} inputMode="numeric" /></label>
            <label>IPTU incluso (R$)<input name="iptu" defaultValue={virgula(e.iptu)} inputMode="decimal" /></label>
            <label>Condomínio incluso (R$)<input name="condominio" defaultValue={virgula(e.condominio)} inputMode="decimal" /></label>
            <label>Emolumentos inclusos (R$)<input name="emolumentos" defaultValue={virgula(e.emolumentos)} inputMode="decimal" /></label>
            <label>Redutor social (R$)<input name="redutor_social" defaultValue={virgula(e.redutor_social)} inputMode="decimal" /><span className="suave">Só residencial: R$ 600,00 por mês.</span></label>
            <label>Outras parcelas inclusas (R$)<input name="outras_valor" defaultValue={virgula(e.outras_valor)} inputMode="decimal" /></label>
            <label>Quais são as outras parcelas<input name="outras_descricao" defaultValue={s(e.outras_descricao)} maxLength={150} placeholder="ex.: seguro incêndio" /></label>
          </Formulario>
          {edicao && (
            <div className="janela-pe">
              <Formulario acao={arquivarImovel} aoConcluir={fechar} botao={<button type="submit" className="secundario">{e.ativo ? "Arquivar imóvel" : "Reativar imóvel"}</button>}>
                <input type="hidden" name="empresa_id" value={empresa.id} />
                <input type="hidden" name="id" value={s(e.id)} />
                <input type="hidden" name="ativo" value={e.ativo ? "false" : "true"} />
              </Formulario>
            </div>
          )}
        </Janela>
      )}
    </>
  );
}
