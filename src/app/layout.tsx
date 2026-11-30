import type { Metadata } from "next";
import { Inter, Montserrat } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--fonte-inter", display: "swap" });
const montserrat = Montserrat({ subsets: ["latin"], weight: ["800"], variable: "--fonte-marca", display: "swap" });

export const metadata: Metadata = { title: "Teu Emissor", description: "Emissão de NFS-e Nacional para empresas do Simples e MEI", icons: { icon: "/marca/icone-192.png", apple: "/marca/icone-192.png" } };

export default function RaizLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${montserrat.variable}`}>
      <body>{children}</body>
    </html>
  );
}
