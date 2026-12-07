import { respostaDoIcone } from "@/lib/icone-resposta";

/**
 * O iOS procura este endereço fixo na raiz quando a página não declara o
 * ícone (ou quando um app o pede direto). A página declara a versão
 * versionada (app/layout.tsx); isto é a rede de segurança, com cache curto.
 */
export function GET() {
  return respostaDoIcone("app", 180, null);
}
