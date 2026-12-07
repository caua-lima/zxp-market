import { respostaDoIcone } from "@/lib/icone-resposta";

/**
 * Endereço ANTIGO do ícone 512×512, mantido porque está gravado em manifests
 * de aparelhos já instalados e em pushes antigos. Serve o desenho atual com
 * cache curto; o que é novo aponta pra /icone/app-512.png?v=… (lib/marca.ts).
 */
export function GET() {
  return respostaDoIcone("app", 512, null);
}
