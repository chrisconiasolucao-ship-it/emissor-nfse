import Link from "next/link";
import { hrefDas, nomeMes, type AbaDas } from "./contexto";

/** Título, escolha do mês e abas do TEU DAS. */
export function CabecalhoDas({ aba, razaoSocial, competencia }: { aba: AbaDas; razaoSocial: string; competencia: string }) {
  return (
    <>
      <div className="cab">
        <div><h1>TEU DAS</h1><p>{razaoSocial} · {aba === "apuracao" ? `apuração de ${nomeMes(competencia)}` : "configurações"}</p></div>
        <form method="get" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input key={competencia} type="month" name="c" defaultValue={competencia.slice(0, 7)} aria-label="Competência" />
          <button type="submit" className="secundario">Ver mês</button>
        </form>
      </div>
      <nav className="abas" aria-label="Partes do TEU DAS" style={{ marginBottom: 16 }}>
        <Link href={hrefDas("apuracao", competencia)} aria-current={aba === "apuracao" ? "page" : undefined}>Apuração do mês</Link>
        <Link href={hrefDas("configuracoes", competencia)} aria-current={aba === "configuracoes" ? "page" : undefined}>Configurações</Link>
      </nav>
    </>
  );
}
