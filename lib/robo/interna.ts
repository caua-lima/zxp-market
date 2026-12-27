import "server-only";

/** Chama outra rota do próprio Dash com a sessão de quem perguntou: a conta (e o cache) é a da tela. */
export function chamarODash(req: Request) {
  const headers = { authorization: req.headers.get("authorization") ?? "" };
  return async <T,>(caminho: string): Promise<T | null> => {
    const r = await fetch(new URL(caminho, req.url), { headers, cache: "no-store" }).catch(() => null);
    return r?.ok ? ((await r.json().catch(() => null)) as T | null) : null;
  };
}
