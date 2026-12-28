import Link from "next/link";
import { hrefDas, nomeMes, type TelaDas } from "./contexto";

/** Título e escolha do mês das telas do TEU DAS (Apuração do mês e Configurações, as duas no menu lateral). */
export function CabecalhoDas({ tela, razaoSocial, competencia }: { tela: TelaDas; razaoSocial: string; competencia: string }) {
  return (
    <>
      <div className="cab">
        <div><h1>TEU DAS</h1><p>{razaoSocial} · {tela === "apuracao" ? `apuração de ${nomeMes(competencia)}` : "configurações"}</p></div>
        <form method="get" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input key={competencia} type="month" name="c" defaultValue={competencia.slice(0, 7)} aria-label="Competência" />
          <button type="submit" className="secundario">Ver mês</button>
        </form>
      </div>
      {tela === "configuracoes" && <p style={{ margin: 0 }}><Link href={hrefDas("apuracao", competencia)}>← Voltar para a apuração de {nomeMes(competencia)}</Link></p>}
    </>
  );
}
