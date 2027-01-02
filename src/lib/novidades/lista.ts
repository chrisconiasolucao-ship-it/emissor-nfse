import { eEscritorio, temModulo, type Perfil } from "@/lib/auth/permissoes";

/**
 * Novidades mostradas na janela ao entrar (pedido do José, 04/12/2026).
 * Para cadastrar uma novidade: acrescente um item no FIM da lista, com um id novo que nunca mude, e escreva o passo a
 * passo dela na Ajuda (src/app/(app)/ajuda/conteudo.ts), apontando o campo ajuda para a seção.
 * Cada usuário vê a janela uma vez (o id vai para app_metadata.novidades_vistas no Supabase Auth, sem SQL),
 * só com as novidades que o perfil dele pode usar e que saíram depois que a conta dele foi criada.
 */
export type Novidade = {
  id: string;
  /** Dia em que entrou no ar (AAAA-MM-DD, horário de Brasília). */
  data: string;
  titulo: string;
  icone: string;
  /** Explicação curta, em texto simples; **negrito** vira <b>. */
  texto: string;
  /** Tela do botão Acessar, conforme o perfil. null = não mostra a novidade para este perfil. */
  link: (p: Perfil) => string | null;
  /**
   * Seção do passo a passo na Ajuda (id em src/app/(app)/ajuda/conteudo.ts). Obrigatório (pedido do José, 07/12/2026):
   * toda funcionalidade nova entra no ar com o passo a passo na Ajuda. O teste da Ajuda confere que o id existe.
   */
  ajuda: string;
};

export const NOVIDADES: Novidade[] = [
  {
    id: "2026-12-agendar-notas",
    ajuda: "agendar",
    data: "2026-12-04",
    titulo: "Agendar notas",
    icone: "📅",
    texto: "Agora você pode deixar notas que se repetem todo mês agendadas: escolha o dia e o horário, e o sistema emite sozinho e manda por e-mail ao tomador. Dá para agendar a partir do **Repetir mês anterior**. O escritório acompanha tudo num painel em **Lista** ou **Kanban**.",
    link: (p) => (!temModulo(p, "emissor") ? null : eEscritorio(p) ? "/agendadas/acompanhar" : "/agendadas"),
  },
  {
    id: "2026-12-empresa-outro-escritorio",
    ajuda: "outro-escritorio",
    data: "2026-12-04",
    titulo: "Mesma empresa em outro escritório",
    icone: "🏢",
    texto: "Agora dá para cadastrar uma empresa mesmo que ela já esteja em outro escritório do TEU EMISSOR. Quando um escritório novo assume a empresa, o antigo recebe um aviso e escolhe **Desativar emissão aqui** ou **Contestar**. Só um escritório emite por vez, e o número da nota nunca se repete.",
    link: (p) => (eEscritorio(p) ? "/empresas/gerenciar" : null),
  },
  {
    id: "2026-12-planilha-clientes",
    ajuda: "planilha-clientes",
    data: "2026-12-06",
    titulo: "Importar notas por planilha de clientes",
    icone: "📄",
    texto: "Tem uma lista de clientes com CPF, nome e valor (ex.: mensalidades de academia)? Em **Importar › Planilha de clientes**, envie a planilha, escolha o serviço uma vez para todas e importe: os clientes novos são cadastrados sozinhos e cada linha vira um rascunho. Depois é só **emitir em lote** ou agendar para todo mês.",
    link: (p) => (temModulo(p, "emissor") ? "/notas/planilha" : null),
  },
  {
    id: "2026-12-boletos",
    ajuda: "boletos",
    data: "2026-12-07",
    titulo: "Boleto junto com a nota",
    icone: "🧾",
    texto: "Agora o boleto pode ir junto com a nota no e-mail e no link de baixar. Anexe o PDF no **agendamento** ou na **nota**, ou vincule vários de uma vez (PDFs ou um ZIP) pelo botão **Vincular boletos** em Agendar notas ou em Notas: o sistema lê o CPF/CNPJ do pagador e o valor e liga cada boleto à nota certa do mês. O que não casar fica em **Boletos para conferir**.",
    link: (p) => (!temModulo(p, "emissor") ? null : eEscritorio(p) ? "/agendadas/acompanhar" : "/agendadas?boletos=1"),
  },
  {
    id: "2026-12-suporte-whatsapp",
    ajuda: "suporte",
    data: "2026-12-14",
    titulo: "Suporte pelo WhatsApp",
    icone: "💬",
    texto: "Ficou com dúvida? Agora o suporte do Teu Emissor atende pelo **WhatsApp (55) 99922-9619**. O botão **Suporte no WhatsApp** fica no canto de baixo do menu e abre a conversa com a mensagem pronta.",
    link: () => "/ajuda#suporte",
  },
  {
    id: "2026-12-repetir-pesquisa",
    ajuda: "s9",
    data: "2026-12-15",
    titulo: "Pesquisa e ordem no Repetir mês anterior",
    icone: "🔎",
    texto: "No **Repetir mês anterior**, a lista de notas agora vem em **ordem alfabética pelo tomador** e tem uma caixa de **pesquisa** (nome, CPF/CNPJ, serviço ou descrição). Clique no título de uma coluna para ordenar por ela. As marcadas que a pesquisa esconde continuam marcadas.",
    link: (p) => (temModulo(p, "emissor") ? "/notas/repetir" : null),
  },
  {
    id: "2026-12-regime-normal",
    ajuda: "regime-normal",
    data: "2026-12-17",
    titulo: "Empresas do Lucro Presumido e do Lucro Real",
    icone: "🏢",
    texto: "Agora o Teu Emissor também emite para empresas fora do Simples: no cadastro da empresa, escolha **Regime Normal — Lucro Presumido** ou **Lucro Real**. A nota já sai com **IBS e CBS** (em 2026 é teste, sem pagar nada) e, até dezembro de 2026, com o PIS e a COFINS da empresa.",
    link: (p) => (temModulo(p, "emissor") && eEscritorio(p) ? "/empresas" : null),
  },
  {
    id: "2026-12-descontos-nota",
    ajuda: "s7",
    data: "2026-12-18",
    titulo: "Desconto incondicional e condicional na nota",
    icone: "🏷️",
    texto: "A Nova nota tem os campos **Desconto incondicional** e **Desconto condicional**. Ao usar uma nota antiga como modelo ou repetir o mês anterior, os descontos dela já vêm preenchidos, vão para a Receita e aparecem no PDF.",
    link: (p) => (!temModulo(p, "emissor") ? null : "/notas/nova"),
  },
  {
    id: "2026-12-dados-obra",
    ajuda: "obra",
    data: "2026-12-22",
    titulo: "Dados da obra na nota",
    icone: "🏗️",
    texto: "Nos serviços de obra e instalação (ex.: **07.02.01**), a nota agora mostra o quadro **Dados da obra**: informe o **CNO** ou o **endereço da obra**. Se uma nota foi rejeitada com o erro **E0370**, abra a nota, clique em **Corrigir e reenviar** e preencha.",
    link: (p) => (!temModulo(p, "emissor") ? null : "/notas/nova"),
  },
  {
    id: "2026-12-editar-usuario-empresa",
    ajuda: "s4",
    data: "2026-12-22",
    titulo: "Editar usuário da empresa",
    icone: "👤",
    texto: "Agora dá para mudar um usuário da empresa depois de salvo. Em **Cadastro da empresa › Usuários da empresa**, clique em **Editar** para trocar o **nome**, o **e-mail** ou o **perfil** (Usuário ou Administrador), ou para **desativar** o acesso de quem saiu.",
    link: (p) => (p.papel === "escritorio_admin" ? "/empresas" : p.papel === "cliente_admin" && p.empresaId ? `/empresas/${p.empresaId}` : null),
  },
  {
    id: "2026-12-arquivar-servicos",
    ajuda: "arquivar-servicos",
    data: "2026-12-26",
    titulo: "Arquivar vários serviços de uma vez",
    icone: "🗂️",
    texto: "A lista de serviços ficou comprida? Em **Serviços**, marque os que não usa mais e clique em **Arquivar**: eles saem da lista e da Nova nota, sem apagar nada. Para trazer de volta, use **Ver arquivados** e **Reativar**.",
    link: (p) => (temModulo(p, "emissor") ? "/servicos" : null),
  },
  {
    id: "2026-12-das-configuracoes",
    ajuda: "das-receita",
    data: "2026-12-27",
    titulo: "Configurações no TEU DAS",
    icone: "⚙️",
    texto: "A **Apuração do mês** agora mostra só o movimento do mês. A **credencial da Receita** e as **receitas e folhas anteriores** foram para **Configurações**, logo abaixo no menu.",
    link: (p) => (eEscritorio(p) && temModulo(p, "das") ? "/das/configuracoes" : null),
  },
  {
    id: "2026-12-apagar-notas",
    ajuda: "apagar-notas",
    data: "2026-12-29",
    titulo: "Apagar notas que não foram emitidas",
    icone: "🗑️",
    texto: "Em **Notas**, os **rascunhos** e as notas **rejeitadas** agora têm o botão **Apagar**. Dá para marcar várias e apagar de uma vez. Nota autorizada continua protegida.",
    link: (p) => (temModulo(p, "emissor") ? "/notas?de=&ate=" : null),
  },
  {
    id: "2026-12-indop-na-nota",
    ajuda: "ibscbs-nota",
    data: "2026-12-29",
    titulo: "IndOp direto na nota",
    icone: "🧩",
    texto: "Nas empresas que mandam **IBS e CBS**, a **classificação** e o **indicador da operação (IndOp)** agora aparecem na própria nota. Se o serviço já tem, eles vêm preenchidos; se não tem, escolha ali mesmo e o sistema **guarda no cadastro do serviço** para a próxima.",
    link: (p) => (temModulo(p, "emissor") ? "/notas/nova" : null),
  },
  {
    id: "2027-01-credencial-empresa",
    ajuda: "das-receita",
    data: "2027-01-02",
    titulo: "TEU DAS sem procuração",
    icone: "🔑",
    texto: "A empresa não deu procuração ao escritório? Agora ela pode gerar a **própria credencial** da Receita, e você cadastra em **TEU DAS › Configurações**. Para as empresas com procuração, continua valendo a credencial do escritório.",
    link: (p) => (temModulo(p, "das") && eEscritorio(p) ? "/das/configuracoes" : null),
  },
];

export type NovidadeTela = { id: string; data: string; titulo: string; icone: string; texto: string; link: string; ajuda: string };

/** Novidades que este perfil pode usar, as mais novas primeiro. criadoEm: quando o usuário foi criado (ISO). */
export function novidadesDoPerfil(p: Perfil, criadoEm: string | null): NovidadeTela[] {
  const desde = criadoEm ? new Date(criadoEm).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) : "";
  return NOVIDADES.flatMap((n) => {
    const link = n.link(p);
    return link && n.data >= desde ? [{ id: n.id, data: n.data, titulo: n.titulo, icone: n.icone, texto: n.texto, link, ajuda: n.ajuda }] : [];
  }).reverse();
}
