import "server-only";
import Link from "next/link";
import { eEscritorio } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { mesAntes } from "@/lib/das/apuracao";
import { ehRegimeGeral, rotuloRegime } from "@/lib/empresa/regime";
import { empresaAtual } from "@/lib/empresa-atual";
import { competenciaAtual } from "@/lib/importacao/repetir-mes";
import { supabaseAdmin } from "@/lib/supabase/admin";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeMes = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]}/${c.slice(0, 4)}`;
/** Valor do banco para um campo de digitação (vírgula decimal). */
export const campo = (v: number | string | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

/** Competência pedida no endereço (?c=AAAA-MM) ou o mês passado. */
export const competenciaDaTela = (c: string | undefined) => (c && /^\d{4}-(0[1-9]|1[0-2])$/.test(c) ? `${c}-01` : mesAntes(competenciaAtual(), 1));
export const mesFechado = (competencia: string) => competencia < competenciaAtual();

export type TelaDas = "apuracao" | "configuracoes";
/** Endereço de cada tela, mantendo o mês escolhido. */
export const hrefDas = (tela: TelaDas, competencia: string) => `${tela === "apuracao" ? "/das" : "/das/configuracoes"}?c=${competencia.slice(0, 7)}`;

/** Perfil, empresa aberta e, se o DAS não vale para ela, o motivo (as duas telas usam). */
export async function contextoDas() {
  const perfil = await perfilAtual();
  const empresa = await empresaAtual(perfil);
  let bloqueio: React.ReactNode = null;
  if (!empresa) {
    bloqueio = <>Abra uma empresa no <Link href="/empresas">Painel inicial</Link> para ver o DAS dela.</>;
  } else if (ehRegimeGeral(empresa.regime)) {
    bloqueio = <>O TEU DAS é só para empresas do Simples Nacional. Esta empresa é do {rotuloRegime(empresa.regime)} (Regime Normal): ela não paga DAS.</>;
  } else {
    const { data: ligado } = await supabaseAdmin().from("empresa_modulo").select("ligado").eq("empresa_id", empresa.id).eq("modulo", "das").maybeSingle();
    if (!ligado?.ligado) bloqueio = <>O TEU DAS ainda não está ligado nesta empresa.{eEscritorio(perfil) && <> Ligue em <Link href={`/empresas/${empresa.id}`}>Cadastro da empresa › Módulos desta empresa</Link>.</>}</>;
  }
  return { perfil, empresa, bloqueio };
}
