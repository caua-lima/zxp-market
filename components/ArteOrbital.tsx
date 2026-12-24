"use client";

import { useEffect, useId, useRef, useState } from "react";
import { desenhoDaArte, type VarianteDaArte } from "@/lib/arte-orbital";
import s from "./ArteOrbital.module.css";

/**
 * A curva da VAZXPRESS como ilustração: elipse inclinada, traço afilado, até
 * três nós luminosos e uma malha de pontos muito discreta. Substitui a arte
 * tropical (sol listrado + coqueiros).
 *
 * Decorativa: aria-hidden, sem foco e sem clique (pointer-events:none no
 * CSS). Nunca fica atrás de tabela, gráfico ou campo — só em faixa de marca.
 *
 * ─── MOVIMENTO ──────────────────────────────────────────────────────────
 *
 *   entrada  a curva se desenha (~800 ms) e um ponto a percorre uma vez —
 *            login. Não repete ao digitar: o efeito depende da montagem.
 *   repouso  um reflexo muito suave atravessa a curva a cada ~16 s —
 *            boas-vindas do Dashboard. Pausa fora da tela (IntersectionObserver
 *            da janela DONA do nó: funciona no documento do minipainel).
 *   pulso    um reflexo único de até 1 s a cada valor novo de `pulso` — a
 *            venda que chega no Ao vivo. Zero = nada.
 *
 * Com prefers-reduced-motion: nada se move, a curva aparece inteira.
 *
 * IDs: gradientes e máscaras são referenciados por url(#id), e duas
 * instâncias na mesma página (lateral + boas-vindas) não podem dividir um id.
 * useId é estável entre servidor e cliente; o que não for [A-Za-z0-9_-] sai,
 * porque o React usa caracteres que url(#…) não aceita sem escape.
 */
export default function ArteOrbital({
  variante,
  className,
  movimento = "nenhum",
  pulso = 0,
  ajuste,
}: {
  variante: VarianteDaArte;
  className?: string;
  movimento?: "nenhum" | "entrada" | "repouso";
  pulso?: number;
  /** preserveAspectRatio do SVG — o enquadramento muda por lugar. */
  ajuste?: string;
}) {
  const bruto = useId();
  const id = `vx${bruto.replace(/[^A-Za-z0-9_-]/g, "")}`;
  const d = desenhoDaArte(variante);
  const ref = useRef<SVGSVGElement>(null);
  const [visivel, setVisivel] = useState(true);

  useEffect(() => {
    if (movimento !== "repouso") return;
    const el = ref.current;
    const Obs = el?.ownerDocument.defaultView?.IntersectionObserver;
    if (!el || !Obs) return;
    const obs = new Obs(([e]) => setVisivel(e.isIntersecting), { threshold: 0.1 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [movimento]);

  const [, , w, h] = d.viewBox.split(" ").map(Number);
  const grad = `${id}g`, gradTras = `${id}t`, brilho = `${id}n`, malha = `${id}m`, mascaraMalha = `${id}k`, fadeMalha = `${id}f`, mascaraDesenho = `${id}d`, luz = `${id}l`;
  const espessuraDoTrilho = Math.max(1.2, d.raioDoNo * 0.95);

  return (
    <svg
      ref={ref}
      className={`${s.arte}${className ? ` ${className}` : ""}`}
      viewBox={d.viewBox}
      preserveAspectRatio={ajuste ?? (variante === "lateral" ? "xMidYMax slice" : "xMidYMid meet")}
      aria-hidden="true"
      focusable="false"
      data-movimento={movimento}
      data-ativo={visivel ? "1" : "0"}
    >
      <defs>
        <linearGradient id={grad} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#0064BA" />
          <stop offset=".55" stopColor="#0095F6" />
          <stop offset="1" stopColor="#19CFFF" />
        </linearGradient>
        <linearGradient id={gradTras} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0095F6" stopOpacity=".15" />
          <stop offset=".6" stopColor="#19CFFF" stopOpacity=".6" />
          <stop offset="1" stopColor="#19CFFF" stopOpacity=".25" />
        </linearGradient>
        <radialGradient id={brilho}>
          <stop offset="0" stopColor="#E6FAFF" />
          <stop offset=".32" stopColor="#19CFFF" stopOpacity=".9" />
          <stop offset="1" stopColor="#19CFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={luz} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset=".5" stopColor="#E6FAFF" />
          <stop offset="1" stopColor="#19CFFF" stopOpacity="0" />
        </linearGradient>
        {d.malha && (
          <>
            <pattern id={malha} width="10" height="10" patternUnits="userSpaceOnUse">
              <circle cx="5" cy="5" r=".75" fill="#56779D" />
            </pattern>
            <radialGradient id={fadeMalha} cx=".6" cy=".52" r=".55">
              <stop offset="0" stopColor="#fff" stopOpacity=".55" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
            <mask id={mascaraMalha}>
              <rect width={w} height={h} fill={`url(#${fadeMalha})`} />
            </mask>
          </>
        )}
        {movimento === "entrada" && (
          <mask id={mascaraDesenho} maskUnits="userSpaceOnUse" x="0" y="0" width={w} height={h}>
            <path className={s.desenho} d={d.trilho} pathLength={100} fill="none" stroke="#fff" strokeWidth={d.raioDoNo * 9} strokeLinecap="round" />
          </mask>
        )}
      </defs>

      {d.malha && <rect width={w} height={h} fill={`url(#${malha})`} mask={`url(#${mascaraMalha})`} />}

      <g mask={movimento === "entrada" ? `url(#${mascaraDesenho})` : undefined}>
        {d.tras && <path d={d.tras} fill={`url(#${gradTras})`} />}
        <path d={d.frente} fill={`url(#${grad})`} />
      </g>

      {d.nos.map((p, i) => (
        <g key={i} className={s.no} style={{ animationDelay: movimento === "entrada" ? `${520 + i * 120}ms` : undefined }}>
          <circle cx={p.x} cy={p.y} r={d.raioDoNo * 2.6} fill={`url(#${brilho})`} opacity=".55" />
          <circle cx={p.x} cy={p.y} r={d.raioDoNo * 0.55} fill="#E6FAFF" />
        </g>
      ))}

      {movimento === "entrada" && (
        <path className={s.ponto} d={d.trilho} pathLength={100} fill="none" stroke="#E6FAFF" strokeWidth={espessuraDoTrilho * 1.6} strokeLinecap="round" />
      )}
      {movimento === "repouso" && (
        <path className={s.reflexo} d={d.trilho} pathLength={100} fill="none" stroke={`url(#${luz})`} strokeWidth={espessuraDoTrilho} strokeLinecap="round" />
      )}
      {pulso > 0 && (
        <path key={pulso} className={s.pulso} d={d.trilho} pathLength={100} fill="none" stroke="#E6FAFF" strokeWidth={espessuraDoTrilho * 1.3} strokeLinecap="round" />
      )}
    </svg>
  );
}
