/**
 * O manifesto do APP DE TAREFAS (/tarefas) — o que o funcionário instala no
 * celular. É um app separado do painel (nome, ícone e tela inicial próprios),
 * mas mora no mesmo site e no mesmo login: nada de outro repositório.
 *
 * `id` próprio pra o navegador não confundir com o painel (que é "/"); o
 * `scope` é o site todo pra o toque numa notificação de tarefa ("/?tab=
 * tarefas&task=…") abrir dentro do app — a raiz manda o Colaborador de volta
 * pra /tarefas levando a tarefa.
 */
import { iconesDoManifest } from "@/lib/manifest-icones";

export const dynamic = "force-static";

export function GET() {
  const manifesto = {
    id: "/tarefas",
    name: "ZXP Tarefas",
    short_name: "Tarefas",
    description: "As tarefas da equipe: o que fazer hoje e na semana, e avisos de tarefa nova.",
    start_url: "/tarefas",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0B0314",
    theme_color: "#0B0314",
    icons: iconesDoManifest(),
  };
  return new Response(JSON.stringify(manifesto), {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      // Endereço estável, conteúdo que muda: sempre revalidar (ver lib/config/cabecalhos.ts).
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
