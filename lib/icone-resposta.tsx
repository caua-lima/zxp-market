import { ImageResponse } from "next/og";
import { VERSAO_DOS_ICONES } from "@/lib/marca";
import { comoDataUri, svgDoDesenho } from "@/lib/icone-desenho";

/**
 * Cache de ícone pela versão pedida.
 *
 * URL com `?v=` da versão ATUAL: o conteúdo daquela URL nunca vai mudar (a
 * próxima mudança de desenho gera outro `v`), então pode ficar um ano no
 * navegador e na CDN. Sem `v`, ou com `v` velho (manifest antigo de um
 * aparelho, payload de push antigo): cache curto e revalidação — essa URL
 * serve o desenho de HOJE, e amanhã pode ser outro.
 */
export function cacheDoIcone(versaoPedida: string | null): string {
  return versaoPedida === VERSAO_DOS_ICONES
    ? "public, max-age=31536000, immutable"
    : "public, max-age=3600, must-revalidate";
}

export function respostaDoIcone(desenho: "app" | "maskable" | "badge", tamanho: number, versaoPedida: string | null): Response {
  const img = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={comoDataUri(svgDoDesenho(desenho))} alt="" width={tamanho} height={tamanho} />
      </div>
    ),
    { width: tamanho, height: tamanho },
  );
  img.headers.set("Cache-Control", cacheDoIcone(versaoPedida));
  return img;
}
