/**
 * Os ícones do topo (sino da Central, aparelho das notificações, reconectar o
 * Mercado Livre) no mesmo traço dos ícones da Central (24 × 24, linha 1,8,
 * pontas redondas) — no lugar dos emojis 🔔 / 📱 / 🔕 / 🔌, que cada sistema
 * desenha de um jeito e coloriam o topo fora da identidade.
 */
type Props = { tamanho?: number; className?: string };

const base = (tamanho: number, className?: string) => ({
  width: tamanho, height: tamanho, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
  "aria-hidden": true, focusable: false, className,
});

/** O sino: a Central de notificações (histórico do time). */
export function IconeSino({ tamanho = 16, className }: Props) {
  return (
    <svg {...base(tamanho, className)}>
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </svg>
  );
}

/** O aparelho: as notificações DESTE celular/computador (não o sino, pra não parecer sino duplicado). */
export function IconeAparelho({ tamanho = 16, className }: Props) {
  return (
    <svg {...base(tamanho, className)}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
      <path d="M11 18.5h2" />
    </svg>
  );
}

/** O aparelho com avisos bloqueados no navegador. */
export function IconeAparelhoBloqueado({ tamanho = 16, className }: Props) {
  return (
    <svg {...base(tamanho, className)}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
      <path d="M4 4l16 16" />
    </svg>
  );
}

/** Atenção: falha ao carregar. */
export function IconeAtencao({ tamanho = 16, className }: Props) {
  return (
    <svg {...base(tamanho, className)}>
      <path d="M12 9v4M12 17h.01" />
      <path d="M10.3 3.9 2.4 18a1.5 1.5 0 0 0 1.3 2.3h16.6a1.5 1.5 0 0 0 1.3-2.3L13.7 3.9a1.5 1.5 0 0 0-2.6 0z" />
    </svg>
  );
}

/** Reconectar: o plugue, a conexão com o Mercado Livre. */
export function IconeReconectar({ tamanho = 16, className }: Props) {
  return (
    <svg {...base(tamanho, className)}>
      <path d="M9 3v4M15 3v4" />
      <path d="M6.5 7h11v3.5a5.5 5.5 0 0 1-11 0V7z" />
      <path d="M12 16v5" />
    </svg>
  );
}

const traco = (d: string) => function Icone({ tamanho = 16, className }: Props) {
  return <svg {...base(tamanho, className)}><path d={d} /></svg>;
};

/** Situações, no lugar de ✓ / ✕ / ? em texto. */
export const IconeCerto = traco("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.3l2.7 2.7L16 9.5");
export const IconeErrado = traco("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9l6 6M15 9l-6 6");
export const IconeDuvida = traco("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4M12 17h.01");
export const IconeSeta = traco("M9 6l6 6-6 6");
/** Ajustes: as chaves deslizantes. */
export const IconeAjustes = traco("M4 7h9M19 7h1M16 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM4 17h2M12 17h8M9 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z");
/** Diagnóstico: o traço do exame. */
export const IconeExame = traco("M3 12.5h4l2.5-7 4.5 13 2.5-6H21");
