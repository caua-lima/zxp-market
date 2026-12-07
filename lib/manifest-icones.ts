import { urlDoIcone } from "@/lib/marca";

/**
 * Os ícones dos dois manifests (painel e Tarefas), versionados.
 *
 * `any` e `maskable` em entradas SEPARADAS: um único arquivo marcado
 * "any maskable" faz o navegador usar o desenho com respiro de maskable
 * também onde não há máscara (Z pequeno no desktop), ou o desenho cheio onde
 * há máscara (Z cortado no Android). O URL muda quando o desenho muda — é o
 * que o Chrome no Android compara pra atualizar o ícone instalado.
 */
export function iconesDoManifest() {
  return [
    { src: urlDoIcone("app-192.png"), sizes: "192x192", type: "image/png", purpose: "any" as const },
    { src: urlDoIcone("app-512.png"), sizes: "512x512", type: "image/png", purpose: "any" as const },
    { src: urlDoIcone("maskable-192.png"), sizes: "192x192", type: "image/png", purpose: "maskable" as const },
    { src: urlDoIcone("maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" as const },
  ];
}
