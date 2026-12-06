/**
 * Arte tropical do tema (sol listrado no horizonte + silhuetas de coqueiro).
 *
 * Desenho ORIGINAL, em SVG local: nada de imagem, logo, personagem ou fonte
 * de terceiros. Puramente decorativa (aria-hidden) e usada só em faixas de
 * identidade — sidebar e boas-vindas do Dashboard —, nunca atrás de tabela,
 * gráfico ou campo.
 */
export default function TropicalArte({ className, idBase = "tp" }: { className?: string; idBase?: string }) {
  const sol = `${idBase}-sol`;
  const recorte = `${idBase}-recorte`;
  return (
    <svg className={className} viewBox="0 0 320 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={sol} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFD166" />
          <stop offset=".45" stopColor="#FF7B39" />
          <stop offset="1" stopColor="#FF2985" />
        </linearGradient>
        {/* As faixas horizontais do sol: recortes, não traços, pra ficarem nítidas em qualquer escala. */}
        <clipPath id={recorte}>
          <rect x="0" y="0" width="320" height="62" />
          <rect x="0" y="66" width="320" height="6" />
          <rect x="0" y="76" width="320" height="5" />
          <rect x="0" y="85" width="320" height="4" />
          <rect x="0" y="93" width="320" height="3" />
        </clipPath>
      </defs>
      <circle cx="232" cy="96" r="46" fill={`url(#${sol})`} clipPath={`url(#${recorte})`} opacity=".9" />
      <rect x="0" y="100" width="320" height="20" fill="#0B0314" opacity=".55" />
      <path d="M0 101 H320" stroke="#00F0FF" strokeOpacity=".35" strokeWidth="1" />
      {/* coqueiro grande, inclinado */}
      <g fill="#07020D">
        <path d="M70 120 C72 96 78 70 92 46 L95 47 C83 72 78 98 78 120 Z" />
        <path d="M93 46 C80 34 60 32 44 40 C60 38 76 42 88 52 Z" />
        <path d="M93 46 C88 30 74 20 58 20 C72 26 82 36 87 50 Z" />
        <path d="M93 46 C102 30 118 26 132 30 C118 33 106 40 97 51 Z" />
        <path d="M93 46 C108 40 124 44 134 56 C120 50 108 50 96 53 Z" />
        <path d="M93 46 C96 58 92 72 82 80 C88 68 90 58 90 50 Z" />
        {/* coqueiro pequeno */}
        <path d="M140 120 C141 106 145 92 152 80 L154 81 C148 94 146 107 146 120 Z" />
        <path d="M153 80 C146 72 134 71 125 76 C135 75 144 78 150 84 Z" />
        <path d="M153 80 C157 70 167 66 176 69 C167 71 160 76 155 84 Z" />
        <path d="M153 80 C162 78 171 82 176 90 C168 86 161 86 154 86 Z" />
        <path d="M153 80 C150 72 142 66 134 66 C142 70 147 76 150 83 Z" />
      </g>
    </svg>
  );
}
