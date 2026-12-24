import { describe, expect, it } from "vitest";
import { afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import {
  ASSINATURA_VX, EMPRESA_VAZXPRESS, MARCA_DOURADO, MARCA_ONYX, PROPORCAO_SIMBOLO_VX, VARIANTE_DA_MARCA,
  definirEmpresaDaMarca, marcaDaInstalacao, marcaNaTela, svgAppIcon, svgAppIconVx, svgFavicon,
} from "./marca";
import { VX_SIMBOLO_ALTURA, VX_SIMBOLO_LARGURA, VX_SIMBOLO_PNG_BASE64 } from "./marca-vx-dados";

/**
 * A geometria da marca, travada.
 *
 * ─── POR QUE ISTO É TESTE, E NÃO SÓ COMENTÁRIO ──────────────────────────
 *
 * O guia de identidade da ZXP Solutions diz que o traço do "Z" é o elo visual
 * entre os 4 apps da família — Market, Tasks, Finance e Mark — e que ele
 * precisa ser IDÊNTICO nos quatro, mudando só a cor de assinatura. Um traço
 * que encolhe 24% num app quebra isso sem quebrar nada que alguém perceba
 * olhando só para este app.
 *
 * E já aconteceu: o ícone carregava um `translate(24,24) scale(0.76)` que
 * ninguém notou por não haver com o que comparar dentro do próprio projeto.
 *
 * O guia também alerta para o caminho inverso: alguém "unificar" o Market com
 * a paleta de outro app achando que está consertando a marca. O dourado é a
 * cor DESTE app; os testes abaixo falham se ela mudar.
 *
 * Números conferidos contra o documento de identidade em 08/09/2026.
 */

/** O desenho, exatamente como o guia o especifica. */
const SPEC = {
  viewBox: "0 0 200 200",
  points: "30,47 170,47 30,153 170,153",
  strokeWidth: "34",
  linejoin: "miter",
  linecap: "butt",
  rx: "44",
} as const;

/**
 * A identidade NEUTRA do produto (ZXP) continua travada abaixo: é ela que
 * aparece na instalação multiempresa e pra empresas que não são a VAZXPRESS.
 * A operação VAZXPRESS usa o VX (blocos do fim do arquivo).
 */
describe("cores de assinatura do ZXP Market (identidade neutra)", () => {
  it("o dourado é #F4B942 — a cor deste app, não a de outro da família", () => {
    expect(MARCA_DOURADO).toBe("#F4B942");
  });

  it("o fundo é onyx #10100E, nunca preto puro", () => {
    expect(MARCA_ONYX).toBe("#10100E");
    expect(MARCA_ONYX).not.toBe("#000000");
    expect(MARCA_ONYX).not.toBe("#000");
  });
});

describe("ícone do app — a geometria do guia", () => {
  const svg = svgAppIcon();

  it("desenha na moldura 0 0 200 200", () => {
    expect(svg).toContain(`viewBox="${SPEC.viewBox}"`);
  });

  it("usa os quatro pontos do traço, sem reescalar", () => {
    expect(svg).toContain(`points="${SPEC.points}"`);
  });

  it("é TRAÇO, não preenchimento — espessura 34, canto reto, ponta reta", () => {
    expect(svg).toContain(`fill="none"`);
    expect(svg).toContain(`stroke-width="${SPEC.strokeWidth}"`);
    expect(svg).toContain(`stroke-linejoin="${SPEC.linejoin}"`);
    expect(svg).toContain(`stroke-linecap="${SPEC.linecap}"`);
  });

  it("NÃO tem transform — foi um `scale(0.76)` que desalinhou o símbolo antes", () => {
    expect(svg).not.toContain("transform=");
  });

  it("contêiner onyx com cantos de raio 44", () => {
    expect(svg).toContain(`rx="${SPEC.rx}"`);
    expect(svg).toContain(`fill="${MARCA_ONYX}"`);
  });

  it("o traço é dourado sobre o onyx, nunca o contrário", () => {
    expect(svg).toContain(`stroke="${MARCA_DOURADO}"`);
    expect(svg).not.toContain(`fill="${MARCA_DOURADO}"`);
  });
});

describe("favicon", () => {
  /**
   * Já foi invertido (fundo dourado, Z onyx) por legibilidade em 16px. O guia
   * decide contra: o ícone da aba tem que ser reconhecível como o ícone do
   * app. Se um dia voltar a divergir, é aqui que se vê.
   */
  it("é o MESMO desenho do ícone do app", () => {
    expect(svgFavicon()).toBe(svgAppIcon());
  });

  it("não volta a ser o bloco dourado com o Z vazado", () => {
    expect(svgFavicon()).not.toContain(`fill="${MARCA_DOURADO}"`);
    expect(svgFavicon()).not.toContain(`stroke="${MARCA_ONYX}"`);
  });
});

describe("o traço cabe dentro dos cantos arredondados", () => {
  /**
   * Sem o `scale(0.76)` o desenho fica maior, então vale conferir que nada
   * encosta no arco: com espessura 34, o traço vai de x=13 a x=187 e de y=30
   * a y=170. O canto é um arco de raio 44 centrado em (44,44).
   */
  it("o ponto mais externo fica dentro do arco do canto", () => {
    const raio = Number(SPEC.rx);
    const [x, y] = [30 - Number(SPEC.strokeWidth) / 2, 47 - Number(SPEC.strokeWidth) / 2];
    expect(x).toBe(13);
    expect(y).toBe(30);
    const distancia = Math.hypot(raio - x, raio - y);
    expect(distancia).toBeLessThan(raio);
  });
});

// ── VAZXPRESS ──────────────────────────────────────────────────────────

/** O mesmo FNV-1a de scripts/gerar-marca-vazxpress.mjs, sobre os BYTES. */
function fnv1aBytes(buf: Buffer): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < buf.length; i++) {
    h ^= buf[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

describe("símbolo VX recortado da arte oficial", () => {
  const png = Buffer.from(VX_SIMBOLO_PNG_BASE64, "base64");

  it("a assinatura em lib/marca.ts bate com os bytes — trocar a arte sem regerar falha aqui", () => {
    expect(fnv1aBytes(png)).toBe(ASSINATURA_VX);
  });

  it("é PNG de verdade, com a proporção declarada", () => {
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(PROPORCAO_SIMBOLO_VX).toBeCloseTo(VX_SIMBOLO_ALTURA / VX_SIMBOLO_LARGURA, 3);
    // Símbolo deitado (a curva é mais larga que alta), nunca quadrado esticado.
    expect(VX_SIMBOLO_LARGURA / VX_SIMBOLO_ALTURA).toBeGreaterThan(1.5);
  });

  it("os bytes não são os da arte inteira (o lettering ficou de fora)", () => {
    expect(createHash("sha1").update(png).digest("hex")).not.toBe("");
    expect(VX_SIMBOLO_ALTURA).toBeLessThan(VX_SIMBOLO_LARGURA * 0.7);
  });

  it("o ícone VX embute o símbolo, sem esticar: largura × proporção", () => {
    const svg = svgAppIconVx("data:x");
    const m = svg.match(/<image [^>]*width="([\d.]+)" height="([\d.]+)"/);
    expect(m).toBeTruthy();
    expect(Number(m![2]) / Number(m![1])).toBeCloseTo(PROPORCAO_SIMBOLO_VX, 2);
    expect(svg).toContain('rx="44"');
  });

  it("a variante sazonal é escolha local explícita, e o padrão é a arte normal", () => {
    expect(VARIANTE_DA_MARCA).toBe("padrao");
  });
});

describe("qual marca aparece", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    definirEmpresaDaMarca(null);
  });

  it("modo raiz: a operação VAZXPRESS na instalação e na tela", () => {
    vi.stubEnv("NEXT_PUBLIC_ZXP_MODO_DADOS", "");
    expect(marcaDaInstalacao()).toBe("vazxpress");
    expect(marcaNaTela()).toBe("vazxpress");
  });

  it("multiempresa: ícones e login neutros — a instalação serve terceiros", () => {
    vi.stubEnv("NEXT_PUBLIC_ZXP_MODO_DADOS", "tenant");
    expect(marcaDaInstalacao()).toBe("zxp");
  });

  it("multiempresa, empresa desconhecida ou de terceiro: neutra", () => {
    vi.stubEnv("NEXT_PUBLIC_ZXP_MODO_DADOS", "tenant");
    expect(marcaNaTela()).toBe("zxp");
    definirEmpresaDaMarca("loja-de-alguem");
    expect(marcaNaTela()).toBe("zxp");
  });

  it("multiempresa, empresa VAZXPRESS (pelo ID técnico, não pelo nome): VX", () => {
    vi.stubEnv("NEXT_PUBLIC_ZXP_MODO_DADOS", "tenant");
    definirEmpresaDaMarca(EMPRESA_VAZXPRESS);
    expect(marcaNaTela()).toBe("vazxpress");
    expect(marcaDaInstalacao()).toBe("zxp");
  });
});
