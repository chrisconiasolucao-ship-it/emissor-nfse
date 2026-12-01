import { redirect } from "next/navigation";
import { perfilAtual } from "@/lib/auth/sessao";
import { destinoAoEntrar } from "@/lib/modulos";

export const dynamic = "force-dynamic";

/** Depois de entrar: um módulo só vai direto para ele (o painel do emissor leva o escritório para Empresas); dois ou mais, a tela de escolha. */
export default async function Inicio() {
  const perfil = await perfilAtual();
  redirect(destinoAoEntrar(perfil.modulos ?? ["emissor"]));
}
