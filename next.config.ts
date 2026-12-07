import type { NextConfig } from "next";

// Cabeçalhos de segurança (a Vercel já manda o Strict-Transport-Security) (nota do securityheaders.com). A CSP libera só o próprio site,
// o Supabase (banco/arquivos) e, nas prévias da Vercel, a barra de comentários (vercel.live).
// Next precisa de script/estilo inline para hidratar a página; por isso 'unsafe-inline'.
// Downloads e o wa.me são navegação (link), que a CSP não restringe.
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseWs = supabase.replace(/^https:/, "wss:");
const previa = process.env.VERCEL_ENV === "preview";
const dev = process.env.NODE_ENV !== "production";
const vercelLive = previa ? " https://vercel.live https://*.pusher.com wss://*.pusher.com" : "";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}${previa ? " https://vercel.live" : ""}`,
  `style-src 'self' 'unsafe-inline'${previa ? " https://vercel.live" : ""}`,
  `img-src 'self' data: blob: ${supabase}${previa ? " https://vercel.live https://vercel.com" : ""}`.trim(),
  `font-src 'self' data:${previa ? " https://vercel.live https://assets.vercel.com" : ""}`,
  `connect-src 'self' ${supabase} ${supabaseWs}${vercelLive}`.replace(/\s+/g, " ").trim(),
  `frame-src 'self' blob:${previa ? " https://vercel.live" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  ...(dev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const cabecalhos = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  // node-forge e xml-crypto usam APIs do Node; ficam fora do bundle do servidor.
  serverExternalPackages: ["node-forge", "xml-crypto", "@xmldom/xmldom", "exceljs"],
  poweredByHeader: false,
  // boleto em PDF (0038) vai um por envio, até 2,5 MB; o padrão de 1 MB recusava boleto com imagem
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  async headers() {
    return [{ source: "/:path*", headers: cabecalhos }];
  },
};

export default nextConfig;
