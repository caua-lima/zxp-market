import { VARIANTES_DE_ICONE, type NomeDoIcone } from "@/lib/marca";
import { respostaDoIcone } from "@/lib/icone-resposta";

/**
 * Todos os ícones da marca, de UMA fonte (lib/marca.ts): favicon PNG, ícone
 * da tela de início do iOS, ícones do manifest (comuns e maskable) e o badge
 * monocromático das notificações. Ver docs/identidade-icones.md.
 */
export async function GET(req: Request, { params }: { params: Promise<{ nome: string }> }) {
  const { nome } = await params;
  const variante = VARIANTES_DE_ICONE[nome as NomeDoIcone];
  if (!variante) return new Response("ícone desconhecido", { status: 404 });
  return respostaDoIcone(variante.desenho, variante.tamanho, new URL(req.url).searchParams.get("v"));
}
