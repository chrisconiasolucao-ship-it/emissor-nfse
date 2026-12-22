"use server";

import { perfilAtual } from "@/lib/auth/sessao";
import { consultarCep, type DadosCep } from "@/lib/empresa/consulta-cep";

/** Rua, bairro e município de um CEP. Nada é gravado: a pessoa confere antes de salvar. */
export async function buscarCep(cep: string): Promise<{ erro: string } | { dados: DadosCep }> {
  await perfilAtual();
  const c = String(cep ?? "").replace(/\D/g, "");
  if (c.length !== 8) return { erro: "CEP inválido." };
  const dados = await consultarCep(c);
  return dados ? { dados } : { erro: "Não achei este CEP. Confira o número ou preencha o endereço à mão." };
}
