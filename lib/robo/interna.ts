import "server-only";

/** Chama outra rota do próprio Dash com a sessão de quem perguntou: a conta (e o cache) é a da tela. */
export function chamarODash(req: Request) {
  const headers = { authorization: req.headers.get("authorization") ?? "" };
  return async <T,>(caminho: string): Promise<T | null> => {
    const r = await fetch(new URL(caminho, req.url), { headers, cache: "no-store" }).catch(() => null);
    return r?.ok ? ((await r.json().catch(() => null)) as T | null) : null;
  };
}

/** Os códigos de anúncio de um produto do Estoque, sempre com o "MLB". */
export function mlbsDe(p: FirebaseFirestore.DocumentData): string[] {
  const lista: string[] = Array.isArray(p.mlbs) && p.mlbs.length ? p.mlbs.map(String) : p.mlb ? [String(p.mlb)] : [];
  return lista.map((m) => m.trim().toUpperCase()).filter(Boolean).map((m) => (m.startsWith("MLB") ? m : `MLB${m}`));
}
