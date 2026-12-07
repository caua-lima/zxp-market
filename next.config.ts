import type { NextConfig } from "next";
import path from "node:path";
import { cabecalhosDeSeguranca, regrasDeCache } from "./lib/config/cabecalhos";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  /**
   * Versão desta build, a mesma no cliente e no servidor (fica gravada nos
   * dois no build). O app compara a sua com a de /api/versao pra saber que
   * há versão nova publicada — ver components/AtualizacaoDoApp.tsx.
   */
  env: {
    NEXT_PUBLIC_VERSAO_DO_APP:
      process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || `local-${Date.now()}`,
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
  // S27 — ver lib/config/cabecalhos.ts.
  async headers() {
    return [
      { source: "/:path*", headers: cabecalhosDeSeguranca({ dev: process.env.NODE_ENV !== "production" }) },
      ...regrasDeCache(),
    ];
  },
};

export default nextConfig;
