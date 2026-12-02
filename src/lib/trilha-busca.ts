/**
 * Trilha de primeiros passos de quem só busca no ADN e baixa em lote (TEU BUSCA ADN, 0034).
 * Função pura: a tela /comecar lê do banco o que já foi feito e esta função diz qual é o próximo passo.
 */
export type EmpresaTrilha = {
  id: string;
  nome: string;
  cnpj: string;
  /** Certificado A1 da empresa (ou de procurador) pronto para buscar no ADN. */
  certificado: boolean;
  certificadoAte: string | null;
  /** Última vez que a busca no ADN andou (cursor salvo). */
  ultimaBusca: string | null;
  /** Último ZIP baixado em lote (log de segurança "exportacao"). */
  ultimoLote: string | null;
};

export type PassoTrilha = { id: "empresa" | "certificado" | "buscar" | "baixar"; titulo: string; texto: string; feito: boolean };

export type Trilha = { passos: PassoTrilha[]; feitos: number; atual: number; pronto: boolean };

export function trilhaBusca(empresas: readonly EmpresaTrilha[], escritorio: boolean): Trilha {
  const tem = empresas.length > 0;
  const passos: PassoTrilha[] = [
    {
      id: "empresa",
      titulo: escritorio ? "Cadastre a empresa" : "Sua empresa",
      texto: escritorio
        ? "Em Cadastrar empresa, envie o certificado A1 (.pfx) dela: CNPJ, razão social e município saem preenchidos e você só confere. Repita para cada empresa."
        : "A sua empresa já foi cadastrada pelo escritório.",
      feito: tem,
    },
    {
      id: "certificado",
      titulo: "Deixe o certificado guardado",
      texto: "A busca no ADN entra na Receita com o certificado A1 da empresa (ou do procurador). Quem cadastrou pelo certificado já tem este passo feito.",
      feito: tem && empresas.every((e) => e.certificado),
    },
    {
      id: "buscar",
      titulo: "Busque as notas no ADN",
      texto: "Abra a empresa em Buscar no ADN e clique em Buscar agora. A primeira busca traz todas as notas prestadas e tomadas e pode levar alguns minutos; pode fechar a tela que ela continua de onde parou.",
      feito: empresas.some((e) => e.ultimaBusca !== null),
    },
    {
      id: "baixar",
      titulo: "Baixe os XMLs em lote",
      texto: "Em Baixar em lote, escolha a competência e se quer prestadas, tomadas ou as duas. Sai um ZIP com os XMLs (e os PDFs, se marcar) para importar no seu sistema contábil.",
      feito: empresas.some((e) => e.ultimoLote !== null),
    },
  ];
  const feitos = passos.filter((p) => p.feito).length;
  const atual = passos.findIndex((p) => !p.feito);
  return { passos, feitos, atual: atual === -1 ? passos.length : atual, pronto: atual === -1 };
}
