"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { enviarBoleto } from "@/app/(app)/boletos/actions";
import { lerZip } from "@/lib/zip/ler-zip";

type Resultado = { nome: string; tipo: "ligado" | "conferir" | "erro"; texto: string };

/**
 * Envio de boletos em PDF (pedido do José, 07/12/2026). Sem destino: vários PDFs ou um ZIP de uma vez, e o
 * sistema cruza cada boleto com a nota da competência escolhida. Com destino ("Anexar boleto" no agendamento
 * ou na nota): liga direto. Os arquivos vão um por vez, para caber no limite de envio do servidor.
 */
export function EnviarBoletos({ empresaId, competencia, competenciaFixa, destino, rotulo = "Vincular boletos" }: {
  empresaId: string;
  /** "AAAA-MM" */
  competencia: string;
  competenciaFixa?: boolean;
  destino?: { tipo: "recorrencia" | "nota"; id: string };
  rotulo?: string;
}) {
  const router = useRouter();
  const [mes, setMes] = useState(competencia);
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [andamento, setAndamento] = useState<string | null>(null);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setResultados([]);
    if (!arquivos.length) return setErro("Escolha o PDF do boleto (ou um ZIP com vários).");
    if (!/^\d{4}-\d{2}$/.test(mes)) return setErro("Escolha o mês (competência).");
    // ZIP: abre aqui mesmo e manda cada PDF
    const pdfs: File[] = [];
    const saida: Resultado[] = [];
    for (const f of arquivos) {
      if (f.name.toLowerCase().endsWith(".zip")) {
        try {
          const lidos = await lerZip(new Uint8Array(await f.arrayBuffer()), (n) => n.toLowerCase().endsWith(".pdf"));
          if (!lidos.length) saida.push({ nome: f.name, tipo: "erro", texto: "o ZIP não tem nenhum PDF" });
          for (const a of lidos) pdfs.push(new File([a.dados as BlobPart], a.nome, { type: "application/pdf" }));
        } catch (err) {
          saida.push({ nome: f.name, tipo: "erro", texto: (err as Error).message });
        }
      } else pdfs.push(f);
    }
    for (const [i, f] of pdfs.entries()) {
      setAndamento(`Lendo ${i + 1} de ${pdfs.length}: ${f.name}`);
      const fd = new FormData();
      fd.set("empresa_id", empresaId);
      fd.set("competencia", mes);
      fd.set("arquivo", f);
      if (destino) { fd.set("destino_tipo", destino.tipo); fd.set("destino_id", destino.id); }
      try {
        const r = await enviarBoleto(fd);
        if ("erro" in r) saida.push({ nome: f.name, tipo: "erro", texto: r.erro });
        else if (r.repetido) saida.push({ nome: f.name, tipo: r.situacao, texto: `já tinha sido enviado (${r.situacao === "ligado" ? "está ligado" : "está para conferir"})` });
        else if (r.situacao === "ligado") saida.push({ nome: f.name, tipo: "ligado", texto: r.para ? `ligado à nota de ${r.para}` : "anexado" });
        else saida.push({ nome: f.name, tipo: "conferir", texto: `para conferir: ${r.motivo ?? "não casou com nenhuma nota"}` });
      } catch {
        saida.push({ nome: f.name, tipo: "erro", texto: "não foi enviado (arquivo grande demais ou falha na conexão)" });
      }
      setResultados([...saida]);
    }
    setResultados(saida);
    setAndamento(null);
    setArquivos([]);
    (e.target as HTMLFormElement).reset();
    router.refresh();
  }

  const ligados = resultados.filter((r) => r.tipo === "ligado").length;
  const conferir = resultados.filter((r) => r.tipo === "conferir").length;
  return (
    <form onSubmit={enviar} className="grade">
      <label className={competenciaFixa ? "largo" : undefined}>{destino ? "PDF do boleto" : "Boletos (PDFs ou um ZIP)"}
        <input type="file" name="arquivos" accept=".pdf,.zip,application/pdf,application/zip" multiple={!destino} onChange={(e) => setArquivos([...(e.target.files ?? [])])} required />
      </label>
      {!competenciaFixa && (
        <label>Mês da nota (competência)<input type="month" value={mes} onChange={(e) => setMes(e.target.value)} required /></label>
      )}
      <div className="acoes largo">
        <button type="submit" disabled={andamento !== null}>{andamento ? "Enviando…" : rotulo}</button>
        {andamento && <span className="suave carregando">{andamento}</span>}
      </div>
      {erro && <div className="msg erro largo">{erro}</div>}
      {resultados.length > 0 && !andamento && (
        <div className={`msg ${conferir || resultados.some((r) => r.tipo === "erro") ? "alerta" : "ok"} largo`}>
          {ligados} {ligados === 1 ? "boleto ligado" : "boletos ligados"}{conferir ? `, ${conferir} para conferir` : ""}.
        </div>
      )}
      {resultados.length > 0 && (
        <ul className="largo lista-boletos">
          {resultados.map((r, i) => (
            <li key={i}><span className={`st ${r.tipo === "ligado" ? "verde" : r.tipo === "conferir" ? "amarelo" : "vermelho"}`}>{r.tipo === "ligado" ? "Ligado" : r.tipo === "conferir" ? "Conferir" : "Erro"}</span> <b>{r.nome}</b> <span className="suave">{r.texto}</span></li>
          ))}
        </ul>
      )}
    </form>
  );
}
