/**
 * O endereço em que o app chama a si mesmo (o cron pedindo as métricas do Dashboard).
 *
 * O cron da Vercel chega pelo endereço DO DEPLOY (zxp-market-abc123….vercel.app), que
 * é trancado: responde com a tela de login da Vercel. Usar `new URL(req.url).origin`
 * ali fazia a rotina receber uma página no lugar dos números e desistir calada — o
 * aviso das 7h, o resumo das 20h e o retrato diário passaram dias sem sair (até
 * 27/12/2026). Em produção vale o endereço público do projeto.
 */
export function origemDoApp(req: Request, env: Record<string, string | undefined> = process.env): string {
  const pedida = new URL(req.url).origin;
  if (env.VERCEL_ENV !== "production") return pedida;
  const configurada = env.APP_URL?.trim().replace(/\/+$/, "");
  if (configurada && /^https:\/\/[^/\s]+$/.test(configurada)) return configurada;
  const projeto = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return projeto ? `https://${projeto}` : pedida;
}
