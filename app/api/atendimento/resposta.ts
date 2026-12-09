import "server-only";
import { NextResponse } from "next/server";
import { FalhaDoAtendimento } from "@/lib/ml/atendimento";
import { EsperaExcedeOrcamento } from "@/lib/ml/fetch-ml";

/** Nada destas rotas vai pra cache: é texto de comprador e estado que muda a cada minuto. */
export const SEM_CACHE = { "Cache-Control": "private, no-store" } as const;

/** Erro → resposta. A mensagem é a que a tela mostra; nunca vai token nem corpo cru do ML. */
export function respostaDeErro(err: unknown): NextResponse {
  if (err instanceof FalhaDoAtendimento) {
    return NextResponse.json({ error: err.erro.codigo, mensagem: err.erro.mensagem, detalhe: err.erro.detalhe }, { status: err.erro.http, headers: SEM_CACHE });
  }
  if (err instanceof EsperaExcedeOrcamento) {
    return NextResponse.json({ error: "limite_ml", mensagem: "O Mercado Livre pediu pra esperar. Tente em um minuto." }, { status: 503, headers: SEM_CACHE });
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (/Token ML não encontrado|Reconecte/i.test(msg)) {
    return NextResponse.json({ error: "token", mensagem: "Conecte (ou reconecte) a conta do Mercado Livre no app." }, { status: 502, headers: SEM_CACHE });
  }
  console.error("atendimento", msg.slice(0, 300));
  return NextResponse.json({ error: "falha", mensagem: "Não foi possível falar com o Mercado Livre agora." }, { status: 500, headers: SEM_CACHE });
}
