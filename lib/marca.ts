/**
 * Marca oficial da ZXP Solutions, como SVG inline.
 *
 * Fonte: public/marca/zxp-*.svg (arquivos entregues pelo dono da marca). O
 * desenho é uma POLILINHA com traço grosso e canto reto — não um polígono
 * preenchido. A versão anterior do app aproximava isso à mão e o peso das
 * hastes ficava diferente do original.
 *
 * Existe aqui como string porque os ícones (favicon, PWA, Apple) são gerados
 * em runtime com ImageResponse, e a forma confiável de desenhar SVG ali é
 * embutir como `data:` URI numa <img> — o renderizador do gerador tem suporte
 * limitado a stroke em elementos SVG soltos, e um traço que não renderiza
 * produziria um ícone em branco sem erro nenhum.
 */

export const MARCA_ONYX = "#10100E";
export const MARCA_DOURADO = "#F4B942";
/**
 * O dourado suave usado como area preenchida nos graficos.
 *
 * Chart.js desenha em canvas e nao enxerga custom property de CSS, entao aqui
 * a cor precisa ser literal. Ficar como literal DENTRO deste modulo mantem
 * uma fonte so — espalhada pelos componentes de grafico, ja eram tres copias.
 */
export const MARCA_DOURADO_SUAVE = "rgba(244,185,66,.12)";

/** Traço do "Z" — idêntico ao arquivo de marca, sem reescalar. */
const TRACO = 'points="30,47 170,47 30,153 170,153" fill="none" stroke-width="34" stroke-linejoin="miter" stroke-linecap="butt"';

/**
 * Ícone do app: fundo onyx com cantos de raio 44, Z dourado.
 *
 * ─── SEM TRANSFORM ──────────────────────────────────────────────────────
 *
 * Havia um `translate(24,24) scale(0.76)` envolvendo o traço: o Z saía a 76%
 * do tamanho e deslocado. O guia de identidade especifica o desenho SEM
 * transform nenhuma, e a razão é o que ele chama de elo entre os 4 apps da
 * família — se cada um encolhe o traço num fator próprio, o "mesmo símbolo em
 * cores diferentes" deixa de ser o mesmo símbolo.
 *
 * O traço em tamanho cheio cabe: com `stroke-width` 34 o desenho ocupa de
 * x=13 a x=187 e de y=30 a y=170, e o ponto mais externo (13,30) fica dentro
 * do arco de raio 44 — nada é cortado pelos cantos.
 */
export function svgAppIcon(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" rx="44" fill="${MARCA_ONYX}"/><polyline ${TRACO} stroke="${MARCA_DOURADO}"/></svg>`;
}

/**
 * Favicon — o MESMO desenho do ícone do app.
 *
 * ─── ERA INVERTIDO, E DEIXOU DE SER ─────────────────────────────────────
 *
 * Antes: fundo dourado, Z onyx, cantos de raio 26. A justificativa era real —
 * em 16-32px o Z vazado sobre fundo escuro perde peso na aba do navegador, e
 * o bloco dourado cheio lê melhor.
 *
 * O guia de identidade decide contra: o símbolo é o traço DOURADO sobre
 * contêiner ONYX, e é isso que conecta os 4 apps da família. Um favicon
 * invertido faz o Market ser o único app cujo ícone na aba não parece com o
 * ícone do próprio app.
 *
 * Fica registrado o custo da escolha: em 16px o Z tem menos presença que
 * tinha. Se isso incomodar na prática, o lugar de reverter é aqui — e a volta
 * é o bloco dourado com o Z onyx, não uma terceira variante.
 */
export function svgFavicon(): string {
  return svgAppIcon();
}

/**
 * Ícone MASKABLE (Android): o sistema recorta o ícone no formato do aparelho
 * (círculo, gota, quadrado arredondado) e pode cortar até 10% de cada borda.
 *
 * Por isso é a ÚNICA variante com o traço reduzido: fundo onyx sangrando até
 * a borda (sem canto arredondado — quem arredonda é o sistema) e o Z inteiro
 * dentro do círculo seguro de raio 40% (80 de 200) em volta do centro. As
 * pontas em "miter" dos cantos agudos do Z vão a ~137 do centro (100,100) —
 * mais longe que os vértices sugerem; medido em pixel no teste. Com escala
 * 0,56 caem pra ~77, dentro da zona segura.
 */
export function svgMaskable(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${MARCA_ONYX}"/><g transform="translate(100 100) scale(0.56) translate(-100 -100)"><polyline ${TRACO} stroke="${MARCA_DOURADO}"/></g></svg>`;
}

/**
 * Ícone pequeno da barra de status no Android (`badge` da notificação).
 *
 * O Android usa SÓ o canal alfa: qualquer cor vira branco e o fundo opaco
 * vira um quadrado branco. Antes o badge era o ícone do app inteiro — na
 * barra aparecia um quadrado chapado. Aqui é o Z sozinho, branco, sobre fundo
 * transparente, com respiro pra não encostar na borda.
 */
export function svgBadge(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g transform="translate(100 100) scale(0.7) translate(-100 -100)"><polyline ${TRACO} stroke="#FFFFFF"/></g></svg>`;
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
 * O sufixo `r1` é a versão do RENDERIZADOR: se a geração do PNG mudar sem o
 * SVG mudar (tamanho, antialias), suba o número.
 */
export const VERSAO_DOS_ICONES = fnv1a([svgAppIcon(), svgMaskable(), svgBadge(), "r1"].join("|"));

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

export function svgDoDesenho(desenho: "app" | "maskable" | "badge"): string {
  return desenho === "maskable" ? svgMaskable() : desenho === "badge" ? svgBadge() : svgAppIcon();
}

/** Data URI pronto pra usar em <img src=...> dentro do ImageResponse. */
export function comoDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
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
