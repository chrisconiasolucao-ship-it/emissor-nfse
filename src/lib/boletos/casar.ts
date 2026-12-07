import { reais } from "@/lib/money";

/**
 * Cruzamento do boleto com a nota (pedido do José, 07/12/2026): na competência escolhida, procura a nota agendada
 * (recorrência) ou avulsa da empresa com o mesmo CPF/CNPJ do tomador e o mesmo valor. Liga só quando há um único
 * candidato; senão o boleto vai para "Boletos para conferir" com o motivo.
 */
export type Candidato = {
  tipo: "recorrencia" | "nota";
  id: string;
  /** CPF/CNPJ do tomador, só dígitos */
  documento: string;
  /** "150.00" */
  valor: string;
  nome: string;
};

export type ResultadoCasamento = { ligar: Candidato } | { motivo: string };

const centavos = (v: string) => Math.round(Number(v) * 100);

export function casarBoleto(b: { pagador: string | null; valor: string | null }, candidatos: Candidato[]): ResultadoCasamento {
  if (!b.pagador) return { motivo: "não achei o CPF/CNPJ do pagador no boleto" };
  const doPagador = candidatos.filter((c) => c.documento === b.pagador);
  if (doPagador.length === 0) return { motivo: "nenhuma nota ou agendamento deste mês para este CPF/CNPJ" };
  if (!b.valor) return { motivo: "o boleto não traz valor" };
  const iguais = doPagador.filter((c) => centavos(c.valor) === centavos(b.valor!));
  // a nota agendada e a nota que ela já gerou são o mesmo candidato: fica a recorrência
  const unicos = iguais.some((c) => c.tipo === "recorrencia") ? iguais.filter((c) => c.tipo === "recorrencia") : iguais;
  if (unicos.length === 1) return { ligar: unicos[0]! };
  if (unicos.length > 1) return { motivo: `mais de uma nota de ${unicos[0]!.nome} com ${reais(b.valor)} neste mês` };
  const valores = [...new Set(doPagador.map((c) => reais(c.valor)))].join(", ");
  return { motivo: `valor diferente: boleto ${reais(b.valor)}, nota de ${doPagador[0]!.nome} ${valores}` };
}
