"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { rodadaBuscaAdn, type RodadaAdnTela } from "@/app/(app)/notas/actions";

type Fase = "parado" | "buscando" | "esperando" | "concluido" | "parou" | "erro";
type Soma = { novos: number; repetidos: number; tomadores: number; servicos: number; competencia: string | null; rodadas: number; eventos: number; etapa: string | null };

const ZERO: Soma = { novos: 0, repetidos: 0, tomadores: 0, servicos: 0, competencia: null, rodadas: 0, eventos: 0, etapa: null };
const ESPERA_OCUPADO_MS = 15_000;
const MAX_ESPERAS = 24; // ~6 min: a busca automática das 6h usa no máximo 5 min
const mesAno = (c: string | null) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : null);
const n = (x: number) => x.toLocaleString("pt-BR");
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Botão "Buscar agora" com andamento na tela: chama rodadas curtas da busca no ADN, uma atrás da outra,
 * até o fim da fila, e mostra quantas notas já vieram e até qual competência chegou. Se outra busca estiver
 * rodando, espera a vez sozinha. O progresso fica salvo a cada página no servidor.
 */
export function BuscaAdn({ empresaId }: { empresaId: string }) {
  const router = useRouter();
  const [fase, setFase] = useState<Fase>("parado");
  const [soma, setSoma] = useState<Soma>(ZERO);
  const [erro, setErro] = useState<string | null>(null);
  const parar = useRef(false);
  const [parando, setParando] = useState(false);
  const ativo = useRef(true);
  useEffect(() => () => { ativo.current = false; }, []);

  const rodando = fase === "buscando" || fase === "esperando";

  // aviso do navegador se tentar fechar a aba no meio (o que já veio fica guardado de qualquer jeito)
  useEffect(() => {
    if (!rodando) return;
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [rodando]);

  async function buscar() {
    parar.current = false;
    setParando(false);
    setErro(null);
    setSoma(ZERO);
    setFase("buscando");
    let total = ZERO;
    let esperas = 0;
    let falhas = 0;
    while (ativo.current) {
      if (parar.current) { setFase("parou"); router.refresh(); return; }
      let r: RodadaAdnTela;
      try {
        r = await rodadaBuscaAdn(empresaId);
        falhas = 0;
      } catch (e) {
        // queda de rede ou do servidor: uma nova tentativa continua de onde parou
        if (++falhas <= 2) { await pausa(5_000); continue; }
        setErro(`A conexão caiu (${e instanceof Error ? e.message : String(e)}). O que já veio está guardado: clique em Buscar agora para continuar.`);
        setFase("erro");
        router.refresh();
        return;
      }
      if (r.ocupado) {
        if (++esperas > MAX_ESPERAS) {
          setErro("Outra busca no ADN está demorando para terminar. Tente de novo em alguns minutos.");
          setFase("erro");
          return;
        }
        setFase("esperando");
        await pausa(ESPERA_OCUPADO_MS);
        setFase("buscando");
        continue;
      }
      if (r.erro) {
        setErro(r.erro);
        setFase("erro");
        router.refresh();
        return;
      }
      total = {
        novos: total.novos + (r.novos ?? 0),
        repetidos: total.repetidos + (r.repetidos ?? 0),
        tomadores: total.tomadores + (r.tomadores ?? 0),
        servicos: total.servicos + (r.servicos ?? 0),
        competencia: r.competencia ?? total.competencia,
        rodadas: total.rodadas + 1,
        eventos: total.eventos + (r.eventos ?? 0),
        etapa: r.etapa ?? null,
      };
      setSoma(total);
      router.refresh(); // atualiza os números e a lista de últimas notas
      if (r.fim) { setFase("concluido"); return; }
    }
  }

  const ate = mesAno(soma.competencia);
  const cadastros = soma.tomadores || soma.servicos
    ? ` Cadastros novos: ${n(soma.tomadores)} tomador(es) e ${n(soma.servicos)} serviço(s).`
    : "";

  return (
    <div className="adn-acao">
      <div className="acoes">
        {rodando
          ? <button type="button" className="secundario" onClick={() => { parar.current = true; setParando(true); }} disabled={parando}>{parando ? "Parando…" : "Parar"}</button>
          : <button type="button" onClick={buscar}>{fase === "parou" || fase === "erro" ? "Continuar busca" : "Buscar agora"}</button>}
      </div>
      {!rodando && fase === "parado" && <small>Também roda sozinha todo dia às 6h.</small>}

      <div className="adn-andamento" role="status" aria-live="polite">
        {fase === "buscando" && (
          <div className="adn-progresso">
            <p className="carregando"><b>Buscando notas no ADN…</b></p>
            <p>
              {soma.rodadas === 0
                ? "Conectando com o certificado da empresa. A primeira leva pode levar até um minuto."
                : soma.etapa === "cancelamentos"
                  ? `Conferindo os cancelamentos das notas já importadas (só na primeira vez). ${n(soma.eventos)} cancelamento(s) ou substituição(ões) encontrados até agora.`
                  : soma.etapa === "impostos"
                    ? "Lendo o ISS e as retenções das notas já importadas (só na primeira vez)."
                    : `${n(soma.novos)} nota(s) nova(s) guardada(s) até agora${soma.repetidos ? `, ${n(soma.repetidos)} já estavam guardadas` : ""}${ate ? `. Já chegou em ${ate}` : ""}.`}
            </p>
            <div className="barra-indeterminada" aria-hidden="true"><span /></div>
            <small>Pode deixar esta tela aberta até terminar. Se sair, o que já veio fica guardado e a próxima busca continua de onde parou.</small>
          </div>
        )}
        {fase === "esperando" && (
          <div className="adn-progresso">
            <p className="carregando"><b>Na fila</b></p>
            <p>Outra busca no ADN está rodando agora (pode ser a automática). Assim que ela terminar, esta começa sozinha.</p>
          </div>
        )}
        {fase === "concluido" && (
          <p className="msg ok">
            {soma.novos || soma.repetidos
              ? `Busca concluída: ${n(soma.novos)} nota(s) nova(s)${soma.repetidos ? `, ${n(soma.repetidos)} já estavam guardadas` : ""}${ate ? `, até ${ate}` : ""}.${cadastros}`
              : "Busca concluída: nenhuma nota nova no ADN para esta empresa."}
            {soma.eventos ? ` ${n(soma.eventos)} cancelamento(s) ou substituição(ões) registrados.` : ""}
          </p>
        )}
        {fase === "parou" && (
          <p className="msg alerta">Busca parada com {n(soma.novos)} nota(s) nova(s){ate ? ` até ${ate}` : ""}. O que veio está guardado; “Continuar busca” segue de onde parou.</p>
        )}
        {fase === "erro" && erro && (
          <p className="msg erro">{erro}{soma.novos ? ` Antes disso vieram ${n(soma.novos)} nota(s) nova(s)${ate ? ` até ${ate}` : ""}.` : ""}</p>
        )}
      </div>
    </div>
  );
}
