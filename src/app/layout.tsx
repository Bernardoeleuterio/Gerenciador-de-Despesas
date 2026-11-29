import type { Metadata, Viewport } from "next";
import { MODO } from "@/lib/modo";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gerenciador de Despesas",
  description:
    "Lance um gasto em segundos e veja no fim do mês quanto a família gastou, em quê e por quem.",
  applicationName: "Gerenciador de Despesas",
  // Instalado no iPhone ("Adicionar à Tela de Início"): abre sem a barra do Safari
  appleWebApp: { capable: true, title: "Despesas", statusBarStyle: "default" },
  // Valores como 1234-5678 não viram link de telefone no iPhone
  formatDetection: { telephone: false },
  // A versão da família não aparece em busca nenhuma; a demo, sim
  robots: MODO === "familia" ? { index: false, follow: false } : undefined,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Com o teclado do celular aberto, a página encolhe junto (o campo de
  // lançamento, fixo embaixo, sobe e continua à vista)
  interactiveWidget: "resizes-content",
  // A página vai até a borda; o campo de baixo respeita a barra do iPhone
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

// Fonte do sistema (sem next/font): carrega na hora no celular, tem cara de
// app nativo e o build não depende de baixar fonte do Google.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
