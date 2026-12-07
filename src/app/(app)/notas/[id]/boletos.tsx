import { EnviarBoletos } from "@/components/enviar-boletos";
import { boletosDaNota } from "@/lib/boletos/guardar";
import { reais } from "@/lib/money";
import { competenciaDe } from "@/lib/recorrentes/agenda";
import { supabaseServidor } from "@/lib/supabase/server";
import { descartarBoleto } from "../../boletos/actions";

/**
 * Cartão "Boleto" da nota (0038): boletos anexados a ela ou ao agendamento dela na mesma competência. Vão junto
 * no e-mail ao tomador e no link de baixar. Quem pode emitir anexa e tira.
 */
export async function BoletosDaNota({ nota, pode }: { nota: { id: string; empresa_id: string; recorrencia_id: string | null; competencia: string | null; situacao: string }; pode: boolean }) {
  if (nota.situacao === "cancelada" || nota.situacao === "substituida") return null;
  const db = await supabaseServidor();
  const { error } = await db.from("boleto").select("id", { head: true }).limit(1);
  if (error) return null; // banco ainda sem o SQL 0038
  const lista = await boletosDaNota(db, nota);
  const competencia = (nota.competencia ?? competenciaDe(new Date())).slice(0, 7);
  return (
    <section className="cartao">
      <div className="cartao-cab">
        <h3>Boleto</h3>
        <span className="suave">{nota.recorrencia_id ? "Vai junto no e-mail automático e no link de baixar." : "Vai junto no e-mail e no link de baixar."}</span>
      </div>
      {lista.length === 0 ? <p className="suave" style={{ margin: "0 0 10px" }}>Nenhum boleto anexado a esta nota.</p> : (
        <ul className="lista-boletos" style={{ marginBottom: 10 }}>
          {lista.map((b) => (
            <li key={b.id}>
              <a href={`/api/boletos/${b.id}?ver=1`} target="_blank" rel="noopener">{b.nome_original ?? "boleto.pdf"}</a>
              <span className="suave">{b.valor ? reais(b.valor) : ""}{b.vencimento ? ` · vence ${b.vencimento.split("-").reverse().join("/")}` : ""}{b.recorrencia_id ? " · do agendamento" : ""}</span>
              {pode && (
                <form action={descartarBoleto}>
                  <input type="hidden" name="empresa_id" value={nota.empresa_id} />
                  <input type="hidden" name="boleto_id" value={b.id} />
                  <input type="hidden" name="nota_id" value={nota.id} />
                  <button type="submit" className="mini secundario">Tirar</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {pode && <EnviarBoletos empresaId={nota.empresa_id} competencia={competencia} competenciaFixa destino={{ tipo: "nota", id: nota.id }} rotulo="Anexar boleto" />}
    </section>
  );
}
