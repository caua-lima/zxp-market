/**
 * Geometria da arte de identidade: a curva que envolve o VX da VAZXPRESS,
 * desenhada como uma elipse INCLINADA (a diagonal do X) com traço afilado nas
 * pontas — fino onde nasce, grosso na frente, fino onde volta por trás.
 *
 * Pura e determinística: o mesmo número de pontos a cada render, sem
 * aleatoriedade (a arte não pode "tremer" entre servidor e cliente nem entre
 * uma abertura e outra). Usada por components/ArteOrbital.tsx em quatro
 * enquadramentos; a geometria é UMA só.
 */

export type Elipse = { cx: number; cy: number; rx: number; ry: number; /** graus, sentido horário */ inclinacao: number };

export type Ponto = { x: number; y: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Ponto da elipse no ângulo `t` (graus). */
export function pontoNaElipse(e: Elipse, t: number): Ponto {
  const a = (t * Math.PI) / 180;
  const th = (e.inclinacao * Math.PI) / 180;
  const ux = e.rx * Math.cos(a);
  const uy = e.ry * Math.sin(a);
  return { x: e.cx + ux * Math.cos(th) - uy * Math.sin(th), y: e.cy + ux * Math.sin(th) + uy * Math.cos(th) };
}

/** Normal externa (unitária) da elipse em `t`. */
function normal(e: Elipse, t: number): Ponto {
  const a = (t * Math.PI) / 180;
  const th = (e.inclinacao * Math.PI) / 180;
  // Gradiente da equação implícita, no referencial da elipse, girado.
  const nx0 = Math.cos(a) / e.rx;
  const ny0 = Math.sin(a) / e.ry;
  const nx = nx0 * Math.cos(th) - ny0 * Math.sin(th);
  const ny = nx0 * Math.sin(th) + ny0 * Math.cos(th);
  const m = Math.hypot(nx, ny) || 1;
  return { x: nx / m, y: ny / m };
}

/**
 * Traço AFILADO entre os ângulos t0 e t1, como área preenchida: espessura
 * zero nas pontas e `espessura` no ponto `pico` (0–1 do caminho). O afilamento
 * é a assinatura da curva do logo — um stroke comum teria pontas cegas.
 */
export function crescente(e: Elipse, t0: number, t1: number, espessura: number, pico = 0.5, passos = 48): string {
  const fora: Ponto[] = [];
  const dentro: Ponto[] = [];
  for (let i = 0; i <= passos; i++) {
    const u = i / passos;
    const t = t0 + (t1 - t0) * u;
    // Perfil assimétrico: sobe até o pico e desce até a outra ponta.
    const v = u <= pico ? u / pico : (1 - u) / (1 - pico);
    const w = espessura * Math.pow(Math.sin((v * Math.PI) / 2), 0.9);
    const p = pontoNaElipse(e, t);
    const n = normal(e, t);
    fora.push({ x: p.x + n.x * w * 0.62, y: p.y + n.y * w * 0.62 });
    dentro.push({ x: p.x - n.x * w * 0.38, y: p.y - n.y * w * 0.38 });
  }
  const pts = [...fora, ...dentro.reverse()];
  return `M${pts.map((p) => `${r2(p.x)} ${r2(p.y)}`).join("L")}Z`;
}

/** A linha central entre t0 e t1 — trilho do reflexo e do ponto que percorre a curva. */
export function trilho(e: Elipse, t0: number, t1: number, passos = 48): string {
  const pts: Ponto[] = [];
  for (let i = 0; i <= passos; i++) pts.push(pontoNaElipse(e, t0 + ((t1 - t0) * i) / passos));
  return `M${pts.map((p) => `${r2(p.x)} ${r2(p.y)}`).join("L")}`;
}

export type VarianteDaArte = "login" | "lateral" | "boas-vindas" | "mini";

export type DesenhoDaArte = {
  viewBox: string;
  /** Trecho da FRENTE (grosso, por cima). */
  frente: string;
  /** Trecho de TRÁS (fino, mais apagado — dá a perspectiva). */
  tras: string | null;
  /** Trilho do reflexo, sobre a frente. */
  trilho: string;
  /** No máximo três nós luminosos. */
  nos: Ponto[];
  /** Malha de pontos atrás (só nas variantes com espaço). */
  malha: boolean;
  /** Raio do nó, na escala do viewBox. */
  raioDoNo: number;
};

/**
 * Os quatro enquadramentos. Mesma curva (inclinação e afilamento), escala e
 * corte diferentes — nunca quatro ilustrações desconexas.
 */
export function desenhoDaArte(v: VarianteDaArte): DesenhoDaArte {
  // Ângulos em graus no sistema do SVG (y pra baixo): 0 = direita, 90 =
  // embaixo, 180 = esquerda, 270 = em cima. A FRENTE nasce fina embaixo à
  // direita (30°), engrossa embaixo à esquerda e afina subindo (215°); a
  // parte de TRÁS continua por cima, fina e apagada, até 345°.
  if (v === "mini") {
    const e: Elipse = { cx: 60, cy: 27, rx: 52, ry: 15, inclinacao: -15 };
    return {
      viewBox: "0 0 120 54",
      frente: crescente(e, 30, 215, 6, 0.6),
      tras: crescente(e, 215, 340, 1.6, 0.45),
      trilho: trilho(e, 30, 340),
      nos: [pontoNaElipse(e, 322)],
      malha: false,
      raioDoNo: 2.2,
    };
  }
  if (v === "lateral") {
    const e: Elipse = { cx: 150, cy: 30, rx: 142, ry: 19, inclinacao: -6 };
    return {
      viewBox: "0 0 300 60",
      frente: crescente(e, 30, 215, 6.5, 0.6),
      tras: crescente(e, 215, 345, 1.8, 0.45),
      trilho: trilho(e, 30, 345),
      nos: [pontoNaElipse(e, 120), pontoNaElipse(e, 318)],
      malha: false,
      raioDoNo: 2.4,
    };
  }
  if (v === "login") {
    const e: Elipse = { cx: 240, cy: 150, rx: 210, ry: 72, inclinacao: -16 };
    return {
      viewBox: "0 0 480 300",
      frente: crescente(e, 28, 216, 17, 0.6),
      tras: crescente(e, 216, 346, 4, 0.45),
      trilho: trilho(e, 28, 346),
      nos: [pontoNaElipse(e, 76), pontoNaElipse(e, 168), pontoNaElipse(e, 310)],
      malha: true,
      raioDoNo: 4,
    };
  }
  // boas-vindas: faixa larga e baixa do Dashboard (~5:1). O corpo da curva
  // fica no meio da faixa, onde não há controle; a ponta fina e a volta por
  // trás seguem pra direita, sob o seletor de período (que é opaco).
  const e: Elipse = { cx: 296, cy: 66, rx: 244, ry: 40, inclinacao: -7 };
  return {
    viewBox: "0 0 560 130",
    frente: crescente(e, 30, 215, 10, 0.6),
    tras: crescente(e, 215, 344, 2.6, 0.45),
    trilho: trilho(e, 30, 344),
    nos: [pontoNaElipse(e, 84), pontoNaElipse(e, 168), pontoNaElipse(e, 304)],
    malha: true,
    raioDoNo: 3,
  };
}
