/**
 * Marcas do app, num lugar só: QUAL marca aparece e com que desenho.
 *
 * ─── DUAS MARCAS, UMA DECISÃO ───────────────────────────────────────────
 *
 * · VAZXPRESS — a operação. V branco, X azul e a curva que envolve os dois.
 *   Os arquivos são RECORTES da arte oficial (public/marca/vazxpress/,
 *   gerados por scripts/gerar-marca-vazxpress.mjs): nada aqui redesenha o VX.
 * · ZXP — a identidade NEUTRA do produto (o Z dourado sobre onyx da ZXP
 *   Solutions). É o que aparece na instalação multiempresa enquanto a empresa
 *   é desconhecida, e pra qualquer empresa que não seja a VAZXPRESS: o VX, a
 *   razão social e o nome VAZXPRESS nunca vão pra cliente de terceiro.
 *
 * ZXP Market continua sendo o NOME DO PRODUTO nas duas — na operação
 * VAZXPRESS ele só deixa de ser o protagonista.
 *
 * Existe como string (e não só como arquivo) porque os ícones (favicon, PWA,
 * Apple, badge) são gerados em runtime com ImageResponse, e a forma confiável
 * de desenhar ali é embutir SVG como `data:` URI numa <img>.
 */

export type MarcaDaTela = "vazxpress" | "zxp";

// ── ZXP (identidade neutra do produto) ─────────────────────────────────
export const MARCA_ONYX = "#10100E";
export const MARCA_DOURADO = "#F4B942";

/** Traço do "Z" — idêntico ao arquivo de marca, sem reescalar. */
const TRACO = 'points="30,47 170,47 30,153 170,153" fill="none" stroke-width="34" stroke-linejoin="miter" stroke-linecap="butt"';

/**
 * Ícone ZXP: fundo onyx com cantos de raio 44, Z dourado, SEM transform — o
 * guia de identidade da família especifica o traço em tamanho cheio (é o elo
 * entre os apps). Com stroke-width 34 o desenho vai de (13,30) a (187,170) e
 * cabe dentro do arco de raio 44.
 */
export function svgAppIcon(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" rx="44" fill="${MARCA_ONYX}"/><polyline ${TRACO} stroke="${MARCA_DOURADO}"/></svg>`;
}

/** Favicon ZXP — o MESMO desenho do ícone do app (o guia decide contra o bloco invertido). */
export function svgFavicon(): string {
  return svgAppIcon();
}

/**
 * Maskable ZXP (Android recorta até 10% de cada borda): fundo sangrando e o Z
 * inteiro dentro do círculo seguro de raio 40% — escala 0,56, medido em pixel
 * no teste (as pontas em miter vão mais longe que os vértices sugerem).
 */
export function svgMaskable(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${MARCA_ONYX}"/><g transform="translate(100 100) scale(0.56) translate(-100 -100)"><polyline ${TRACO} stroke="${MARCA_DOURADO}"/></g></svg>`;
}

/** Badge ZXP: o Android usa SÓ o alfa — Z branco sobre transparente, com respiro. */
export function svgBadge(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g transform="translate(100 100) scale(0.7) translate(-100 -100)"><polyline ${TRACO} stroke="#FFFFFF"/></g></svg>`;
}

// ── VAZXPRESS (a operação) ─────────────────────────────────────────────

/** Cores amostradas da arte oficial (miolo do X e fundo, longe das bordas). */
export const CORES_VX = {
  fundo: "#020412",
  navegacao: "#071124",
  azul: "#0095F6",
  ciano: "#19CFFF",
} as const;

/**
 * Hash dos bytes do símbolo recortado (lib/marca-vx-dados.ts). O gerador
 * reescreve esta linha; lib/marca.test.ts confere que ela bate com os bytes —
 * trocar a arte sem regerar falha o teste, e trocar a arte troca a versão de
 * todos os ícones.
 */
export const ASSINATURA_VX = "6c32d424";

/** Proporção altura/largura do símbolo recortado (sem o lettering). */
export const PROPORCAO_SIMBOLO_VX = 0.6048;
/** Proporção altura/largura do logo completo (símbolo + VAZXPRESS). */
export const PROPORCAO_LOGO_VX = 0.7156;

/** Os recortes, por tamanho de uso. Fonte: scripts/gerar-marca-vazxpress.mjs. */
export const ARQUIVOS_VX = {
  simbolo160: "/marca/vazxpress/vx-simbolo-160.webp",
  simbolo480: "/marca/vazxpress/vx-simbolo-480.webp",
  logo640: "/marca/vazxpress/vazxpress-logo-640.webp",
  logo1200: "/marca/vazxpress/vazxpress-logo-1200.webp",
  natal1200: "/marca/vazxpress/vazxpress-natal-1200.webp",
} as const;

export type VarianteDaMarca = "padrao" | "natal";

/**
 * Variante sazonal: ESCOLHA LOCAL E EXPLÍCITA, aqui no código. Não há
 * configuração no banco nem ativação por data — trocar pra "natal" é uma
 * mudança revisada e publicada como qualquer outra. A touca e o vermelho
 * ficam restritos à arte sazonal: o resto da interface não muda, e os ícones
 * instalados nunca recebem a variante.
 */
export const VARIANTE_DA_MARCA: VarianteDaMarca = "padrao";

/** Fundo dos ícones VX: o azul-noite da arte, com o halo frio atrás do símbolo. */
const FUNDO_ICONE_VX = `<defs><radialGradient id="f" cx="50%" cy="44%" r="72%"><stop offset="0" stop-color="#0D2448"/><stop offset=".55" stop-color="#061230"/><stop offset="1" stop-color="${CORES_VX.fundo}"/></radialGradient></defs>`;

const imagemVx = (uri: string, largura: number, y?: number) => {
  const altura = +(largura * PROPORCAO_SIMBOLO_VX).toFixed(2);
  const x = +((200 - largura) / 2).toFixed(2);
  const yy = y ?? +((200 - altura) / 2).toFixed(2);
  return `<image href="${uri}" x="${x}" y="${yy}" width="${largura}" height="${altura}" preserveAspectRatio="xMidYMid meet"/>`;
};

/**
 * Ícone VX (app, Apple, favicon PNG): o símbolo recortado, sem o lettering
 * (ilegível em 32px), sobre o fundo da mesma família da arte — sem borda
 * quadrada visível. Cantos de raio 44 como o ícone da família.
 * `simbolo` é o data URI do PNG (lib/marca-vx-dados.ts), passado de fora pra
 * este módulo não levar os bytes pro navegador.
 */
export function svgAppIconVx(simbolo: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${FUNDO_ICONE_VX}<rect width="200" height="200" rx="44" fill="url(#f)"/>${imagemVx(simbolo, 168)}</svg>`;
}

/** Maskable VX: fundo sangrando, símbolo dentro do círculo seguro (raio 40%), medido em pixel no teste. */
export function svgMaskableVx(simbolo: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${FUNDO_ICONE_VX}<rect width="200" height="200" fill="url(#f)"/>${imagemVx(simbolo, 132)}</svg>`;
}

/** Badge VX: só a silhueta, branca, sobre transparente — o Android usa só o alfa. */
export function svgBadgeVx(simbolo: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><filter id="b" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter></defs><g filter="url(#b)">${imagemVx(simbolo, 176)}</g></svg>`;
}

/**
 * Hash curto e determinístico (FNV-1a 32 bits). Puro: roda no servidor, no
 * cliente e no Service Worker, sem crypto.
 */
function fnv1a(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Versão dos ícones: muda SOZINHA quando o desenho muda (é o hash dos SVGs),
 * e só então. Vai como `?v=` em toda URL de ícone — o navegador, o Android e
 * o cache da CDN tratam a URL nova como arquivo novo, e a URL antiga pode ser
 * guardada por um ano sem risco de servir desenho velho com nome novo.
 *
 * Entram os dois desenhos e a marca da instalação (o modo multiempresa troca
 * o ícone, então troca a URL); os bytes do VX entram pela ASSINATURA_VX.
 * O sufixo `r2` é a versão do RENDERIZADOR: se a geração do PNG mudar sem o
 * SVG mudar (tamanho, antialias), suba o número.
 */
export const VERSAO_DOS_ICONES = fnv1a([
  marcaDaInstalacao(),
  svgAppIcon(), svgMaskable(), svgBadge(),
  svgAppIconVx(ASSINATURA_VX), svgMaskableVx(ASSINATURA_VX), svgBadgeVx(ASSINATURA_VX),
  "r2",
].join("|"));

/** As variantes servidas por app/icone/[nome]/route.tsx. Nome do arquivo → tamanho e desenho. */
export const VARIANTES_DE_ICONE = {
  "favicon-32.png": { tamanho: 32, desenho: "app" },
  "apple-180.png": { tamanho: 180, desenho: "app" },
  "app-192.png": { tamanho: 192, desenho: "app" },
  "app-512.png": { tamanho: 512, desenho: "app" },
  "maskable-192.png": { tamanho: 192, desenho: "maskable" },
  "maskable-512.png": { tamanho: 512, desenho: "maskable" },
  "badge-96.png": { tamanho: 96, desenho: "badge" },
} as const satisfies Record<string, { tamanho: number; desenho: "app" | "maskable" | "badge" }>;

export type NomeDoIcone = keyof typeof VARIANTES_DE_ICONE;

/** URL versionada de um ícone — a única forma de referenciar ícone no app. */
export function urlDoIcone(nome: NomeDoIcone): string {
  return `/icone/${nome}?v=${VERSAO_DOS_ICONES}`;
}

/**
 * ─── NOME DA LOJA E TEXTOS DO PRODUTO (S24) ─────────────────────────────
 *
 * Nome da loja e textos do produto (S24).
 *
 * O app nasceu como o painel de UMA loja (VAZXPRESS), e o nome dela estava
 * escrito na tela, no título da aba, no manifesto do app instalado e na capa
 * do DRE. No modo empresa cada cliente vê o nome DELE (tenants/{id}.name, que
 * o servidor devolve em /api/sessao); no modo raiz — a operação de antes da
 * virada — continua VAZXPRESS.
 *
 */

export const NOME_DA_OPERACAO_LEGADA = "VAZXPRESS";

export function modoEmpresaNaTela(): boolean {
  return process.env.NEXT_PUBLIC_ZXP_MODO_DADOS === "tenant";
}

export function cadastroAbertoNaTela(): boolean {
  return modoEmpresaNaTela() && process.env.NEXT_PUBLIC_ZXP_CADASTRO_ABERTO === "1";
}

let nomeDaEmpresaAtual: string | null = null;

/** Guardado no login (carregarEmpresaDaSessao), antes da primeira tela da empresa. */
export function definirNomeDaEmpresa(nome: string | null): void {
  nomeDaEmpresaAtual = nome?.trim() || null;
}

export function nomeDaLoja(): string {
  if (!modoEmpresaNaTela()) return NOME_DA_OPERACAO_LEGADA;
  return nomeDaEmpresaAtual ?? "Sua loja";
}

export function frasesDoProduto(): { titulo: string; subtitulo: string; descricao: string } {
  if (!modoEmpresaNaTela()) {
    return {
      titulo: `ZXP Market | Dashboard ${NOME_DA_OPERACAO_LEGADA}`,
      subtitulo: `Dashboard da ${NOME_DA_OPERACAO_LEGADA} no Mercado Livre`,
      descricao: `ZXP Market — dashboard financeiro e operacional da ${NOME_DA_OPERACAO_LEGADA} no Mercado Livre. Um produto ZXP Solutions.`,
    };
  }
  return {
    titulo: "ZXP Market | Gestão para vendedores do Mercado Livre",
    subtitulo: "Gestão financeira e operacional para quem vende no Mercado Livre",
    descricao: "ZXP Market — lucro, estoque, metas e operação de quem vende no Mercado Livre Brasil. Um produto ZXP Solutions.",
  };
}

/**
 * ─── QUAL MARCA ─────────────────────────────────────────────────────────
 *
 * Instalação (ícones, favicon, manifesto, login — o que existe antes de
 * saber a empresa): modo raiz é a operação VAZXPRESS; modo multiempresa é a
 * identidade neutra do produto, porque a mesma instalação serve terceiros.
 *
 * Tela (depois do login): no modo raiz, VAZXPRESS. No multiempresa, o VX só
 * aparece pra empresa VAZXPRESS — reconhecida pelo ID técnico da empresa
 * (o de scripts/migrar-dados-tenant.mjs), não pelo nome, que qualquer
 * cadastro poderia repetir. Empresa desconhecida = neutra.
 */
export const EMPRESA_VAZXPRESS = "vazxpress";

let empresaDaMarca: string | null = null;

/** Guardado no login, junto com o nome (lib/firebase/data.ts → carregarEmpresaDaSessao). */
export function definirEmpresaDaMarca(tenantId: string | null): void {
  empresaDaMarca = tenantId?.trim() || null;
}

export function marcaDaInstalacao(): MarcaDaTela {
  return modoEmpresaNaTela() ? "zxp" : "vazxpress";
}

export function marcaNaTela(): MarcaDaTela {
  if (!modoEmpresaNaTela()) return "vazxpress";
  return empresaDaMarca === EMPRESA_VAZXPRESS ? "vazxpress" : "zxp";
}
