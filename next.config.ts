import type { NextConfig } from "next";
import { lerModo } from "./src/lib/modo";
import { cabecalhosDeSeguranca } from "./src/lib/seguranca";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // CSP, Referrer-Policy e cia. em toda resposta (ver src/lib/seguranca.ts)
  async headers() {
    return [
      {
        source: "/:path*",
        headers: cabecalhosDeSeguranca({
          modo: lerModo(process.env.NEXT_PUBLIC_MODO),
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
          desenvolvimento: process.env.NODE_ENV === "development",
        }),
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
