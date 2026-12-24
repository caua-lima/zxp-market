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
