import { redirect } from "next/navigation";

/** A tela de boletos virou a janela "Vincular boletos" em Agendar notas (pedido do José, 07/12/2026). */
export default function Boletos() {
  redirect("/agendadas?boletos=1");
}
