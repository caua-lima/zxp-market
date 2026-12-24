"use client"; // Limites de erro são componentes de cliente.

import { LogoDaMarca } from "@/components/Marca";

/**
 * Erro no próprio layout raiz: esta tela SUBSTITUI o layout, então não tem o
 * globals.css nem as fontes — as cores da identidade vão aqui mesmo, por
 * extenso (os mesmos valores de --vx-* em app/globals.css).
 */
const COR = { fundo: "#020412", azul: "#0095F6", ciano: "#19CFFF", sobreAzul: "#00101F", texto: "#F7FBFF", texto2: "#BDCEE5", apagado: "#91A9C5", linha: "#263D5C", link: "#5DCBFF" };

export default function ErroGeral({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="pt-BR" style={{ background: COR.fundo, colorScheme: "dark" }}>
      <body style={{ margin: 0, minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: "32px 20px", boxSizing: "border-box",
        background: `radial-gradient(60% 50% at 50% 30%,rgba(0,149,246,.16),transparent 70%),${COR.fundo}`, color: COR.texto,
        fontFamily: "system-ui,-apple-system,'Segoe UI',sans-serif", textAlign: "center" }}>
        <title>Algo falhou · ZXP Market</title>
        <main style={{ width: "min(440px,100%)", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          <LogoDaMarca largura={190} />
          <span style={{ fontSize: ".75rem", fontWeight: 800, letterSpacing: ".18em", textTransform: "uppercase", color: COR.link }}>Algo falhou</span>
          <h1 style={{ margin: 0, fontSize: "1.75rem", fontWeight: 700, lineHeight: 1.15 }}>O app não carregou</h1>
          <p style={{ margin: 0, fontSize: ".95rem", lineHeight: 1.55, color: COR.texto2 }}>
            Pode ter sido uma falha passageira de conexão. Tente de novo; se continuar, recarregue a página.
          </p>
          <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
            <button type="button" onClick={() => retry()} style={{ minHeight: 40, padding: "0 18px", border: 0, borderRadius: 10, fontWeight: 700, fontSize: ".9rem", cursor: "pointer",
              color: COR.sobreAzul, background: `linear-gradient(115deg,${COR.azul},${COR.ciano})` }}>Tentar de novo</button>
            <button type="button" onClick={() => window.location.assign("/")} style={{ minHeight: 40, padding: "0 18px", borderRadius: 10, fontWeight: 700, fontSize: ".9rem", cursor: "pointer",
              color: COR.texto, background: "transparent", border: `1px solid ${COR.linha}` }}>Recarregar</button>
          </div>
          {error.digest && <p style={{ margin: "4px 0 0", fontSize: ".75rem", color: COR.apagado }}>Referência: {error.digest}</p>}
        </main>
      </body>
    </html>
  );
}
