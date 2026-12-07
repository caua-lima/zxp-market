import type { Metadata, Viewport } from "next";
import { Oswald, Plus_Jakarta_Sans } from "next/font/google";
import { AuthProvider } from "@/lib/firebase/auth-context";
import ViewportVisivel from "@/components/ViewportVisivel";
import AtualizacaoDoApp from "@/components/AtualizacaoDoApp";
import "./globals.css";
import { frasesDoProduto, urlDoIcone } from "@/lib/marca";

// Tema tropical (06/12/2026), parente do ZXP Finance: Plus Jakarta Sans no
// corpo (menus, tabelas, números — legível e com algarismos tabulares) e
// Oswald SÓ no título de página e na marca. Fonte condensada em tabela,
// formulário ou KPI atrapalha a leitura, por isso fica restrita. As duas via
// next/font: self-hosted, sem CDN em runtime e sem layout shift.
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });
const oswald = Oswald({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-oswald", display: "swap" });

export const metadata: Metadata = {
  // Hierarquia de marca: ZXP Solutions (matriz) > VAZXPRESS (a loja) >
  // ZXP Market (ESTE dashboard). O app se apresentava como "ZXP Solutions",
  // que é a matriz, não o produto — o nome do repositório (zxp-market) já
  // refletia isso antes do app.
  // S24: no modo empresa o título não é de uma loja só (lib/marca.ts).
  title: frasesDoProduto().titulo,
  description: frasesDoProduto().descricao,
  applicationName: "ZXP Market",
  /**
   * Ícones declarados à mão, com `?v=` da versão do desenho (lib/marca.ts).
   * Eram arquivos de convenção (app/icon.tsx, app/apple-icon.tsx): o hash que
   * o Next põe neles acompanha o ARQUIVO, não o desenho em lib/marca.ts — uma
   * mudança de cor lá não mudaria a URL, e o navegador seguiria com o velho.
   */
  icons: {
    // O /favicon.ico (app/favicon.ico) o Next já declara sozinho, com hash do arquivo.
    icon: [{ url: urlDoIcone("favicon-32.png"), type: "image/png", sizes: "32x32" }],
    apple: [{ url: urlDoIcone("apple-180.png"), sizes: "180x180", type: "image/png" }],
  },
  // manifest.ts na raiz do app já é linkado automaticamente pelo Next — isto
  // aqui é só a parte que o manifest NÃO cobre: o iOS Safari ignora o
  // manifest pra instalação e só reconhece "Adicionar à Tela de Início" via
  // estas meta tags apple-* específicas.
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "ZXP Market",
  },
  // O Next só emite a tag padrão `mobile-web-app-capable` — iOS mais antigo
  // (antes do WebKit adotar o padrão) só reconhece a variante `apple-*`.
  // Mantendo as duas cobre os dois casos.
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B0314",
  width: "device-width",
  initialScale: 1,
  /**
   * `cover` é o que faz o iOS reportar as áreas seguras via
   * `env(safe-area-inset-*)`. Sem ele aquelas variáveis valem SEMPRE zero, e
   * qualquer tentativa de compensar o notch no CSS vira código morto.
   *
   * Com `apple-mobile-web-app-capable` ligado (acima), o app instalado ocupa a
   * tela inteira — incluindo a faixa do notch. Sem compensar, a barra de topo
   * fica embaixo do relógio e da bateria: foi o "bugado lá em cima" relatado
   * num iPhone 13. O contrapeso está em `.topbar` (app/globals.css).
   */
  viewportFit: "cover",
  /**
   * O que o teclado virtual faz com a página. O padrão do Chrome no Android é
   * `resizes-visual`: o teclado cobre o layout SEM encolhê-lo, então um modal com
   * `max-height:100dvh` continua do tamanho da tela cheia, e o botão Salvar (no
   * rodapé) fica ATRÁS do teclado. Com `resizes-content` o layout encolhe junto e
   * `dvh`/`fixed` seguem a área realmente visível. O iOS Safari ignora esta chave
   * (lá o teclado sempre sobrepõe) — a validação no iPhone continua sendo do aparelho.
   */
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${jakarta.variable} ${oswald.variable}`}>
      <body>
        <ViewportVisivel />
        <AuthProvider>{children}</AuthProvider>
        <AtualizacaoDoApp />
      </body>
    </html>
  );
}
