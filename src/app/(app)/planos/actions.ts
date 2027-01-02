"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { auditar } from "@/lib/auditoria/audit";
import { eEscritorio, exigir } from "@/lib/auth/permissoes";
import { perfilAtual } from "@/lib/auth/sessao";
import { abrirCobranca, ligarNoAsaas, semSql, type Cobranca } from "@/lib/cobranca/abrir";
import { asaas, buscarAssinatura } from "@/lib/cobranca/asaas";
import { empresasQueContam } from "@/lib/cobranca/contagem";
import { faixaPara, numeroDaFaixa, valorNaFaixa, type Faixa } from "@/lib/cobranca/regras";
import { avisarDono } from "@/lib/envio/avisar-dono";
import { dinheiro, reais } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DIAS_TESTE, vencimentoDaAssinatura } from "@/lib/teste-emissao";
import { hojeSP, testeDaConta } from "@/lib/teste-emissao-dados";
import type { Estado } from "../notas/actions";

const dataBR = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");

/** Liga os 7 dias grátis da emissão: uma vez por conta, sem cartão e sem cobrança (0049). */
export async function iniciarTeste(): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(eEscritorio(perfil), "Só o escritório liga o teste da emissão.");
  const db = supabaseAdmin();
  const { data: ate, error } = await db.rpc("fn_iniciar_teste_emissao", { p_conta_id: perfil.contaId, p_quem: perfil.usuarioId });
  if (error) return { erro: error.code === "P0001" ? error.message : "Não deu para ligar o teste agora. Tente de novo ou fale com o suporte." };
  await auditar(db, { empresaId: null, acao: "iniciar_teste_emissao", entidade: "conta", entidadeId: perfil.contaId, depois: { ate }, quem: perfil.usuarioId });
  const { data: conta } = await db.from("conta").select("nome, telefone").eq("id", perfil.contaId).maybeSingle();
  after(() => avisarDono(`Teste da emissão: ${conta?.nome ?? "uma conta"} começou`, [
    `${conta?.nome ?? "Uma conta"} ligou os ${DIAS_TESTE} dias grátis da emissão. O teste vai até ${dataBR(String(ate))}.`,
    `Contato: ${[perfil.nome, perfil.email, conta?.telefone].filter(Boolean).join(" · ")}`,
  ]));
  revalidatePath("/", "layout");
  redirect("/empresas");
}

const contratoSchema = z.object({
  empresas: z.coerce.number("informe quantas empresas vão emitir").int("informe quantas empresas vão emitir").min(1, "informe quantas empresas vão emitir").max(100_000, "quantidade de empresas inválida"),
  /** valor que a pessoa viu na tela: se a tabela mudou enquanto isso, ela precisa ver de novo */
  valor_visto: z.string(),
  nome: z.string().trim().min(2, "informe o nome de quem paga").max(200),
  documento: z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v.length === 11 || v.length === 14, "informe o CNPJ ou CPF completo"),
  email: z.email("informe o e-mail que recebe a cobrança").transform((v) => v.trim().toLowerCase()),
  telefone: z.string().trim().max(30).optional().transform((v) => v || null),
  aceite: z.literal("on", "marque que concorda com a mensalidade"),
});

/**
 * Contratação que ficou pela metade (ex.: o Asaas caiu no meio). Se a assinatura já existe lá, termina; se não,
 * descarta a linha para começar de novo. Nos primeiros 2 minutos pode ser outro clique ainda em andamento: espera.
 */
async function resolverIncompleta(db: SupabaseClient, c: Cobranca & { criado_em: string }): Promise<"terminada" | "descartada" | "andamento"> {
  if (Date.now() - Date.parse(c.criado_em) < 120_000) return "andamento";
  if (await buscarAssinatura(asaas(), c.id)) {
    await ligarNoAsaas(db, c);
    return "terminada";
  }
  const { error } = await db.from("cobranca").update({ situacao: "cancelada", cancelada_em: new Date().toISOString() }).eq("id", c.id).eq("situacao", "criando");
  if (error) throw new Error(error.message);
  return "descartada";
}

/** O próprio escritório contrata: escolhe pela quantidade de empresas, cria a mensalidade e fica com a emissão liberada. */
export async function contratarPlano(_: Estado, form: FormData): Promise<Estado> {
  const perfil = await perfilAtual();
  exigir(perfil.ativo && perfil.papel === "escritorio_admin", "Só o administrador do escritório contrata o plano.");
  const r = contratoSchema.safeParse(Object.fromEntries(form));
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join("; ") };
  const d = r.data;
  const db = supabaseAdmin();
  try {
    const teste = await testeDaConta(perfil.contaId);
    if (teste.tipo === "nenhuma") return { erro: "A sua conta já tem a emissão liberada. Para mudar de plano, fale com o suporte." };
    const { data: conta } = await db.from("conta").select("nome, tipo, situacao").eq("id", perfil.contaId).maybeSingle();
    if (!conta || conta.tipo !== "escritorio") return { erro: "Para contratar como empresa, fale com o suporte." };
    if (conta.situacao === "suspensa") return { erro: "A sua conta está suspensa. Fale com o suporte." };

    const { data: ja, error: e1 } = await db.from("cobranca").select("*").eq("conta_id", perfil.contaId).eq("tipo", "escritorio").neq("situacao", "cancelada").maybeSingle();
    if (e1) throw new Error(semSql(e1.message));
    if (ja?.situacao === "ativa") return { erro: "O seu escritório já tem um plano. Atualize a página." };
    if (ja) {
      const como = await resolverIncompleta(db, ja as Cobranca & { criado_em: string });
      if (como === "andamento") return { erro: "A sua contratação está sendo criada. Espere 2 minutos e tente de novo." };
      if (como === "terminada") { revalidatePath("/", "layout"); return { ok: true, mensagem: "Plano contratado." }; }
    }

    const { data: faixas, error: e2 } = await db.from("cobranca_faixa").select("ate_empresas, valor, valor_extra");
    if (e2) throw new Error(semSql(e2.message));
    const tabela = (faixas ?? []) as Faixa[];
    const contam = (await empresasQueContam(db, perfil.contaId)).length;
    if (d.empresas < contam) return { erro: `O seu escritório já tem ${contam} ${contam === 1 ? "empresa que emitiu" : "empresas que emitiram"} nota. Informe pelo menos ${contam}.` };
    const f = faixaPara(tabela, d.empresas);
    if (!f) return { erro: "Não há plano para essa quantidade. Fale com o suporte." };
    const faixa = { limite_empresas: f.ate_empresas, valor_base: dinheiro(f.valor), valor_extra: f.valor_extra ? dinheiro(f.valor_extra) : null };
    // empresa acima do limite da última faixa só soma quando começar a emitir, como na tela Cobrança (0046)
    const valor = valorNaFaixa(faixa, contam);
    if (faixa.valor_base !== d.valor_visto) return { erro: "O valor do plano mudou. Atualize a página para ver o valor de hoje." };

    const vencimento = vencimentoDaAssinatura(teste, hojeSP());
    const a = await abrirCobranca(db, { contaId: perfil.contaId, tipo: "escritorio", empresas: [], faixa, valor, trava: true, quem: perfil.usuarioId, pagador: { nome: d.nome, documento: d.documento, email: d.email, telefone: d.telefone, vencimento } });
    if (!a.ok) {
      if (!a.gravada) return { erro: a.erro };
      // dados recusados (ex.: CPF inválido): descarta, para a pessoa corrigir e enviar de novo na hora
      if (a.recusada && !(await buscarAssinatura(asaas(), a.id!))) {
        await db.from("cobranca").update({ situacao: "cancelada", cancelada_em: new Date().toISOString() }).eq("id", a.id!);
        return { erro: `${a.erro} Confira os dados e tente de novo.` };
      }
      console.error(JSON.stringify({ acao: "contratar_plano", cobranca: a.id, erro: a.erro }));
      return { erro: "A contratação não terminou. Espere 2 minutos e clique em Contratar de novo: não cobra em dobro. Se continuar, fale com o suporte." };
    }
    after(() => avisarDono(`Plano contratado: ${conta.nome}, ${reais(valor)} por mês`, [
      `${conta.nome} contratou a Faixa ${numeroDaFaixa(tabela, f.ate_empresas)} (até ${f.ate_empresas} empresas) por ${reais(valor)} ao mês. Informou ${d.empresas} ${d.empresas === 1 ? "empresa" : "empresas"}.`,
      `1º vencimento: ${dataBR(vencimento)}. A emissão já está liberada.`,
      `Contato: ${[d.nome, d.email, d.telefone].filter(Boolean).join(" · ")}`,
    ]));
    revalidatePath("/", "layout");
    return { ok: true, mensagem: "Plano contratado." };
  } catch (e) {
    console.error(JSON.stringify({ acao: "contratar_plano", conta: perfil.contaId, erro: String(e) }));
    return { erro: "Não deu para contratar agora. Tente de novo em alguns minutos ou fale com o suporte." };
  }
}
