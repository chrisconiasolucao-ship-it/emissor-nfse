"use client";

import { useState, type ReactNode } from "react";

/** Nome do arquivo no content-disposition (filename*=UTF-8''... ou filename="..."). */
function nomeDoCabecalho(cd: string | null): string | null {
  if (!cd) return null;
  const utf = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(cd);
  if (utf?.[1]) { try { return decodeURIComponent(utf[1].trim()); } catch { /* cai no simples */ } }
  const simples = /filename\s*=\s*"?([^";]+)"?/i.exec(cd);
  return simples?.[1] ? simples[1].trim() : null;
}

/**
 * Botão de baixar arquivo sem sair da tela: busca o arquivo por trás, mostra "Gerando…" enquanto o
 * servidor monta o PDF/Excel e entrega como download. Se der erro, a mensagem aparece ao lado do
 * botão em vez de abrir uma página só com o texto do erro. Sem JavaScript, continua sendo um link.
 */
export function BotaoBaixar({ href, className = "botao", nome, children }: {
  href: string; className?: string; nome?: string; children: ReactNode;
}) {
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function baixar(e: React.MouseEvent<HTMLAnchorElement>) {
    // Ctrl/Cmd+clique ou botão do meio: deixa o navegador fazer o que o usuário pediu
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (gerando) return;
    setGerando(true);
    setErro(null);
    try {
      const r = await fetch(href, { credentials: "same-origin", cache: "no-store" });
      if (!r.ok) {
        const tipo = r.headers.get("content-type") ?? "";
        let msg = "";
        if (tipo.includes("json")) msg = String((await r.json().catch(() => ({})))?.erro ?? "");
        else if (tipo.startsWith("text/plain")) msg = (await r.text()).slice(0, 300);
        throw new Error(msg || `o servidor respondeu ${r.status}`);
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nomeDoCabecalho(r.headers.get("content-disposition")) ?? nome ?? "arquivo";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setErro(`Não foi possível baixar: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGerando(false);
    }
  }

  return (
    <span className="baixar">
      <a className={className} href={href} download={nome ?? ""} onClick={baixar}
        aria-busy={gerando} aria-disabled={gerando} style={gerando ? { opacity: 0.7, cursor: "progress" } : undefined}>
        {gerando ? "Gerando…" : children}
      </a>
      {erro && <span className="msg erro baixar-erro" role="alert">{erro}</span>}
    </span>
  );
}
