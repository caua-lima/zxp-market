"use client";

import { ZxpMark } from "@/components/ZxpMark";
import { ARQUIVOS_VX, PROPORCAO_LOGO_VX, PROPORCAO_SIMBOLO_VX, VARIANTE_DA_MARCA, marcaNaTela, type MarcaDaTela } from "@/lib/marca";

/**
 * A marca na interface — a escolha (VAZXPRESS ou neutra) vem de lib/marca.ts,
 * o desenho dos recortes da arte oficial. Ninguém mais decide isso.
 *
 * <img> simples e não next/image: são arquivos pequenos já recortados por
 * tamanho (o srcset escolhe), e o otimizador do Next viraria uma chamada a
 * /_next/image por símbolo no servidor sem ganho nenhum. Altura e largura
 * explícitas: nada pula quando a imagem chega.
 */

/** O símbolo VX sem o lettering: lateral recolhida, topo no celular, minipainel. */
export function SimboloDaMarca({ largura = 40, marca, className }: { largura?: number; marca?: MarcaDaTela; className?: string }) {
  if ((marca ?? marcaNaTela()) === "zxp") return <ZxpMark size={Math.round(largura * 0.72)} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={ARQUIVOS_VX.simbolo160}
      srcSet={`${ARQUIVOS_VX.simbolo160} 160w, ${ARQUIVOS_VX.simbolo480} 480w`}
      sizes={`${largura}px`}
      width={largura}
      height={Math.round(largura * PROPORCAO_SIMBOLO_VX)}
      alt=""
      aria-hidden="true"
      decoding="async"
      draggable={false}
      style={{ display: "block", flexShrink: 0 }}
    />
  );
}

/**
 * O logo completo (símbolo + VAZXPRESS) — entrada e áreas com espaço. Nunca
 * esticado: a altura sai da proporção do recorte. Na marca neutra, o Z da ZXP
 * com o nome do produto.
 */
export function LogoDaMarca({ largura = 220, marca, className, rotulo = "VAZXPRESS" }: { largura?: number; marca?: MarcaDaTela; className?: string; rotulo?: string }) {
  if ((marca ?? marcaNaTela()) === "zxp") {
    return (
      <span className={className} style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
        <ZxpMark size={Math.round(largura * 0.2)} />
        <span className="font-display" style={{ fontWeight: 700, letterSpacing: ".04em", fontSize: Math.max(16, Math.round(largura * 0.1)) }}>ZXP MARKET</span>
      </span>
    );
  }
  if (VARIANTE_DA_MARCA === "natal") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className={className}
        src={ARQUIVOS_VX.natal1200}
        width={largura}
        height={Math.round(largura * 0.75)}
        alt={rotulo}
        decoding="async"
        draggable={false}
        style={{ display: "block", maskImage: "radial-gradient(closest-side, #000 72%, transparent)", WebkitMaskImage: "radial-gradient(closest-side, #000 72%, transparent)" }}
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={ARQUIVOS_VX.logo640}
      srcSet={`${ARQUIVOS_VX.logo640} 640w, ${ARQUIVOS_VX.logo1200} 1200w`}
      sizes={`${largura}px`}
      width={largura}
      height={Math.round(largura * PROPORCAO_LOGO_VX)}
      alt={rotulo}
      decoding="async"
      draggable={false}
      style={{ display: "block" }}
    />
  );
}
