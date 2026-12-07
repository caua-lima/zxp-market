import { NextResponse } from "next/server";

/**
 * A versão publicada agora (a desta build). Pública e sem dado nenhum: o app
 * aberto compara com a versão com que foi carregado. Nunca em cache — é a
 * resposta que diz se o cache está velho.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    { versao: process.env.NEXT_PUBLIC_VERSAO_DO_APP ?? "desconhecida" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
