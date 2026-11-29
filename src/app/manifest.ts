import type { MetadataRoute } from "next";
import { MODO } from "@/lib/modo";

/**
 * O que o celular precisa para instalar o app na tela inicial: nome, ícones
 * e como abrir (sem a barra do navegador). Sai no build, como arquivo
 * estático, em /manifest.webmanifest.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: MODO === "demo" ? "Gerenciador de Despesas (demonstração)" : "Gerenciador de Despesas",
    short_name: "Despesas",
    description: "Lance um gasto em segundos e veja no fim do mês quanto a família gastou, em quê e por quem.",
    lang: "pt-BR",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["finance"],
    icons: [
      { src: "/icones/192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icones/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android recorta no formato do aparelho (círculo, gota...): o desenho fica na área segura
      { src: "/icones/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icones/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
