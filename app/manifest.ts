import type { MetadataRoute } from "next";
import { frasesDoProduto } from "@/lib/marca";
import { iconesDoManifest } from "@/lib/manifest-icones";

// Convenção de arquivo do Next.js: isto vira /manifest.webmanifest e é
// linkado no <head> automaticamente — é o que faz o navegador (Android/
// desktop) oferecer "Instalar app". No iOS quem faz esse papel são as
// meta tags apple-* configuradas em app/layout.tsx, o manifest sozinho
// não é suficiente lá.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: frasesDoProduto().titulo.replace(" | ", " — "),
    short_name: "ZXP Market",
    description: frasesDoProduto().descricao,
    /**
     * Identidade da instalação. Sem `id`, o navegador usa o start_url ("/") —
     * declarar o mesmo valor não muda nada pra quem já instalou e trava a
     * identidade: o ícone e o nome podem mudar sem virar "outro app"
     * instalado ao lado do antigo.
     */
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // Livre, e não "portrait-primary": travar em retrato tirava do celular a orientação em que as tabelas
    // largas (Pedidos, Estoque, DRE) são legíveis, e o teclado virtual em retrato já é o pior caso. O
    // layout é medido em paisagem (844x390) sem elemento fora da tela. Instalações antigas do PWA só
    // pegam o valor novo ao reinstalar.
    orientation: "any",
    background_color: "#0B0314",
    theme_color: "#0B0314",
    icons: iconesDoManifest(),
  };
}
