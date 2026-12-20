/**
 * MARGEM DE UMA PROMOÇÃO, na página de promoções do ML.
 *
 * Puro (sem chrome.* nem DOM): testado em lib/domain/margem-promocao-extensao.test.ts.
 * O content script (promocoes.js) só lê os números da tela e chama isto.
 *
 * ─── A CONTA ────────────────────────────────────────────────────────────
 *
 * A mesma do simulador de preço do Dash (lib/domain/preco-simulacao.ts):
 *
 *   lucro  = repasse − custo − imposto
 *   margem = lucro ÷ preço final
 *
 * O "Você recebe" que o ML mostra em cada promoção JÁ É o repasse: preço em
 * promoção menos tarifa de venda e custo de envio do Full, com a redução de
 * tarifa da campanha aplicada (medido em 22/11/2026: R$ 21,31 − 0,64 − 2,40 =
 * R$ 18,27). Usar esse número em vez de recalcular a tarifa é o que faz a
 * margem bater com a promoção que o ML está oferecendo, e não com uma tabela.
 *
 * Imposto incide sobre o PREÇO FINAL (a venda), como no resto do app. O custo
 * é o custo médio VIGENTE HOJE (custoNaData), que vem do Dash.
 */

/** "R$ 1.234,56" / "-R$ 2,40" / "R$ 18,27 Preço*…" → 1234.56 / -2.4 / 18.27 (o PRIMEIRO valor do texto). */
export function lerReais(texto) {
  const m = String(texto || "").match(/(-?)\s*R\$\s*(-?)([\d.]+(?:,\d{1,2})?)/);
  if (!m) return null;
  const n = Number(m[3].replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return (m[1] || m[2]) ? -n : n;
}

/**
 * Só aceita um texto que SEJA um valor em reais ("R$ 19,07", "R$ 23,47/u",
 * "-R$ 2,40"), nunca uma frase com um valor dentro. `lerReais` pega o primeiro
 * R$ de qualquer texto, e na janela da promoção isso leu "Inclui redução de
 * R$ 0,30 nas suas tarifas" como o "Você recebe" (30/11/2026: margem −56,6%
 * onde a real era 21,8%).
 */
export function soReais(texto) {
  const t = String(texto || "").replace(/\s+/g, " ").trim();
  if (!/^-?\s*R\$\s*-?[\d.]+(?:,\d{1,2})?(?:\s*\/\s*u)?\*?$/i.test(t)) return null;
  return lerReais(t);
}

/**
 * Custo que não pode ser verdadeiro: R$ 0,01 é o que sobra de um cadastro
 * sem custo (Erva Chimarrão Nativa, 30/11/2026) e dá margem de ~100%. Melhor
 * dizer que o custo está estranho do que mostrar uma margem inventada.
 */
export const CUSTO_MINIMO = 0.1;
export function custoSuspeito(custo) {
  const c = Number(custo);
  return Number.isFinite(c) && c > 0 && c < CUSTO_MINIMO;
}

/** "#4662183905" no texto da linha → "MLB4662183905". */
export function mlbDaLinha(texto) {
  const m = String(texto || "").match(/#(\d{6,})/);
  return m ? `MLB${m[1]}` : null;
}

/**
 * FRETE DA PÁGINA × FRETE REAL (17/12/2026, Sertanejo).
 *
 * Cada promoção traz, escondido no ⓘ do "Você recebe", o detalhe da conta do
 * ML: "Tarifa de venda -R$ 4,19 · Custo de envio do Mercado Livre · Você
 * oferece frete grátis · -R$ 16,45 · Você recebe R$ 54,19". Nos anúncios com
 * frete grátis oferecido, esse envio é bem maior do que o vendedor paga nos
 * pedidos reais (R$ 9,15) — a margem aparecia 4,6% e era 14%. Nos outros
 * anúncios a página bate com os pedidos.
 *
 * `freteDoDetalhe` lê o envio desse texto; `ajusteDeFrete` diz quanto somar ao
 * "Você recebe" pra trocar o envio da página pelo real — só quando a diferença
 * é grande (R$ 2 e 20% do frete da página), porque no item barato o envio da
 * página muda com o preço (meia: 5,65 a R$ 14,45; 6,85 a R$ 19) e a mediana
 * real não tem essa precisão.
 */
export function freteDoDetalhe(texto) {
  const t = String(texto || "").replace(/\s+/g, " ");
  const i = t.search(/Custo de envio/i);
  if (i < 0) return null;
  const resto = t.slice(i);
  const fim = resto.search(/Você recebe/i);
  const m = (fim >= 0 ? resto.slice(0, fim) : resto).match(/-\s*R\$\s*([\d.]+(?:,\d{1,2})?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function ajusteDeFrete(fretePagina, freteReal, { minimo = 2, proporcao = 0.2 } = {}) {
  const p = Number(fretePagina);
  const r = Number(freteReal);
  if (fretePagina == null || freteReal == null || !Number.isFinite(p) || !Number.isFinite(r) || p < 0 || r < 0) return 0;
  const dif = p - r;
  if (Math.abs(dif) < Math.max(minimo, p * proporcao)) return 0;
  return Math.round(dif * 100) / 100;
}

/**
 * @param {{ recebe: number, precoFinal: number, custo: number, impostoPct: number }} e
 * @returns {{ lucro: number, margem: number, imposto: number } | null}
 */
export function margemDaPromocao(e) {
  const recebe = Number(e.recebe);
  const preco = Number(e.precoFinal);
  const custo = Number(e.custo);
  if (!(preco > 0) || !Number.isFinite(recebe) || !(custo >= CUSTO_MINIMO)) return null;
  const imposto = preco * (Math.max(Number(e.impostoPct) || 0, 0) / 100);
  const lucro = recebe - custo - imposto;
  return { lucro, margem: (lucro / preco) * 100, imposto };
}

/** Mesmas faixas do Dash (lib/domain/calc.ts › getMarginStatus). */
export function statusDaMargem(margem, meta = 10) {
  if (margem < 0) return "prejuizo";
  if (margem >= meta) return "saudavel";
  return "atencao";
}

/**
 * Repasse necessário pra bater a meta, no mesmo preço — quanto o "você
 * recebe" teria de ser. Serve pra dizer, numa promoção vermelha, o tamanho
 * do buraco em reais e não só em %.
 */
export function repasseParaMeta(precoFinal, custo, impostoPct, meta) {
  const preco = Number(precoFinal);
  if (!(preco > 0)) return null;
  return custo + preco * (Math.max(Number(impostoPct) || 0, 0) / 100) + preco * (meta / 100);
}

const brl = (n) => `R$ ${Math.abs(n).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
export const reais = (n) => `${n < 0 ? "−" : ""}${brl(n)}`;
export const pct = (n) => `${n < 0 ? "−" : ""}${Math.abs(n).toFixed(1).replace(".", ",")}%`;

/**
 * OPORTUNIDADE DE MARGEM (pedido do dono, 23/11/2026).
 *
 * Num anúncio com uma promoção ATIVA, outra promoção oferecida pelo ML (as de
 * "Participar") é oportunidade quando:
 *   - o preço final é PARECIDO com o da ativa (até `tolerancia`, 8% por padrão
 *     — trocar 19,90 por 19,30 é a mesma faixa pro comprador; trocar por 15,00
 *     não é a mesma decisão), e
 *   - o lucro por venda SOBE pelo menos `minimo` (R$ 0,05).
 *
 * Exemplo do dono: ativa a R$ 19,90 recebendo R$ 16,17; outra a R$ 19,30
 * recebendo R$ 16,98 → +R$ 0,81 de repasse, imposto até cai: oportunidade.
 *
 * A diferença de lucro NÃO depende do custo (é o mesmo produto): Δlucro =
 * Δ"você recebe" − Δimposto. Por isso funciona até em anúncio sem custo no Dash.
 *
 * @param {{ precoFinal: number, recebe: number }} ativa
 * @param {{ precoFinal: number, recebe: number }} candidata
 * @returns {{ ganho: number, difPreco: number, difPrecoPct: number } | null}
 */
export function oportunidadeDeMargem(ativa, candidata, impostoPct = 0, { tolerancia = 0.08, minimo = 0.05 } = {}) {
  const pa = Number(ativa?.precoFinal), ra = Number(ativa?.recebe);
  const pc = Number(candidata?.precoFinal), rc = Number(candidata?.recebe);
  if (!(pa > 0) || !(pc > 0) || !Number.isFinite(ra) || !Number.isFinite(rc)) return null;
  const difPreco = pc - pa;
  const difPrecoPct = difPreco / pa;
  if (Math.abs(difPrecoPct) > tolerancia + 1e-9) return null;
  const taxa = Math.max(Number(impostoPct) || 0, 0) / 100;
  const ganho = (rc - ra) - difPreco * taxa;
  if (ganho < minimo - 1e-9) return null;
  return { ganho, difPreco, difPrecoPct: difPrecoPct * 100 };
}

/**
 * COLUNAS DA JANELA DA PROMOÇÃO.
 *
 * A janela põe as opções lado a lado: "Promoção" e "Exclusivo meli+" ao
 * alterar uma promoção; "Atual" e "Nova proposta!" na contraproposta. Antes a
 * margem saía só da primeira coluna — na contraproposta, a margem do preço
 * ATUAL, e nada na proposta que se está digitando (dono, 20/12/2026).
 *
 * Os rótulos ficam numa coluna à esquerda e os valores na mesma altura; o que
 * diz de que coluna é um "Você recebe" é o preço final mais perto dele na
 * horizontal. Preço que não está em uso (campo desabilitado) também conta como
 * vizinho: assim o "Você recebe" de uma coluna nunca vai parar na outra.
 *
 * @param {{ x: number, usavel: boolean }[]} precos  o que está na linha "Preço final", com o centro na horizontal
 * @param {{ x: number }[]} recebes  os valores da linha "Você recebe"
 * @returns {{ preco: number, recebe: number }[]}  pares de índices, um por coluna, na ordem de `recebes`
 */
export function parearColunas(precos, recebes) {
  const pares = [];
  const usados = new Set();
  recebes.forEach((r, j) => {
    let perto = -1;
    precos.forEach((p, i) => {
      if (perto < 0 || Math.abs(p.x - r.x) < Math.abs(precos[perto].x - r.x)) perto = i;
    });
    if (perto < 0 || !precos[perto].usavel || usados.has(perto)) return;
    usados.add(perto);
    pares.push({ preco: perto, recebe: j });
  });
  return pares;
}

/**
 * Situação de uma promoção pelo texto do cabeçalho dela: "ATIVA", "PROGRAMADA"
 * ou "oferecida" (as de "Participar", que o ML propõe).
 */
export function situacaoDaPromocao(cabecalho, botoes = "") {
  const t = String(cabecalho || "").toUpperCase();
  if (/\bATIVA\b/.test(t)) return "ativa";
  if (/\bPROGRAMADA\b/.test(t)) return "programada";
  if (/participar/i.test(String(botoes)) && !/deixar de participar/i.test(String(botoes))) return "oferecida";
  return "outra";
}
