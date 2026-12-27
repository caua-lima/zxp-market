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
 * é grande (R$ 2 e 20% do frete da página): numa diferença pequena, a página pode
 * estar mais em dia que as vendas (o ML mediu o pacote de novo).
 *
 * O envio real é o da FAIXA DE PREÇO da promoção (27/12/2026). Antes era um número
 * só por anúncio, e o Sertanejo a R$ 89,90 aparecia com os R$ 9,15 que valem abaixo
 * de R$ 79: a margem era 14% e a marca dizia 22%.
 */
export function freteNoDash(item, preco) {
  const faixa = item && Array.isArray(item.fretes) && preco > 0 ? item.fretes.find(([de, ate]) => preco >= de && (ate == null || preco < ate)) : null;
  return faixa ? faixa[2] : null;
}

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
 * ou "oferecida" (as que o ML propõe: "Participar", e "Melhorar" na proposta
 * de competitividade que aparece dentro da ativa).
 */
export function situacaoDaPromocao(cabecalho, botoes = "") {
  const t = String(cabecalho || "").toUpperCase();
  if (/\bATIVA\b/.test(t)) return "ativa";
  if (/\bPROGRAMADA\b/.test(t)) return "programada";
  if (/participar|melhorar/i.test(String(botoes)) && !/deixar de participar/i.test(String(botoes))) return "oferecida";
  return "outra";
}

// ── O QUE DIZER DE CADA ANÚNCIO NA ABA DE PROMOÇÕES (25/12/2026) ─────────────
/*
 * O dono abriu a aba com um anúncio vendendo a preço cheio, sem nenhuma
 * promoção ativa, e a extensão dizia "ZXP ✓": a busca só olhava anúncio que JÁ
 * tinha promoção ativa. As regras que ele escolheu:
 *
 *   - SEM PROMOÇÃO ATIVA: avisar no topo e na linha; apontar a oferta do ML de
 *     maior lucro que deixe pelo menos 10% (se nenhuma deixa, dizer pra não
 *     entrar); e até quanto dá pra baixar num desconto próprio sem furar os 10%.
 *   - "NOVA PROPOSTA PARA GANHAR COMPETITIVIDADE!" (a linha azul, em que o ML
 *     pede um preço menor): mostrar a margem e quanto se perde por venda, e só
 *     contar como oportunidade se ainda sobrarem 10%.
 *   - PROMOÇÃO ATIVA QUE DEIXA MENOS DE 10%: avisar no topo e na linha, com o que
 *     fazer pra voltar aos 10%. O cupom da loja ("carrinhos abandonados") fica
 *     fora da conta: a margem é a mesma que aparece na promoção.
 *
 * E uma regra nossa: na dúvida, dizer que não leu. Nada de "✓" nem de "sem
 * promoção" quando a tela não deu certeza (estado "naoLido").
 */

/**
 * Uma promoção da linha, como o promocoes.js lê.
 * @typedef {object} Promocao
 * @property {string} situacao  "ativa" | "programada" | "oferecida" | "outra" (não deu pra entender)
 * @property {string} titulo
 * @property {string} periodo  como está na tela ("16 a 31/dez"), ou ""
 * @property {boolean} competitividade
 * @property {boolean} relampago
 * @property {number | null} precoFinal
 * @property {number | null} recebeML  o "Você recebe" da tela
 * @property {number | null} fretePagina
 * @property {number | null} tarifa  já com a redução da campanha
 * @property {number} reducao
 *
 * O anúncio no Estoque do Dash (app/api/widget/custos).
 * `fretes`: o envio das vendas reais por faixa de preço, [de, até (null = sem fim), envio].
 * @typedef {{ custo: number, impostoPct: number, fretes?: [number, number | null, number][] }} ItemDoDash
 *
 * @typedef {{ lucro: number, margem: number, imposto: number, recebe: number, ajuste: number }} Conta
 *
 * O que uma linha mostra do custo de vender (amostraDaLinha).
 * @typedef {{ tarifa: number, pontos: { preco: number, frete: number }[] }} Amostra
 */

/**
 * Margem mínima da operação. É fixa: a meta do mês (que pinta as marcas) pode
 * subir, e nem por isso uma promoção que deixa 10% passa a não servir.
 */
export const MARGEM_MINIMA = 10;

/**
 * Vale o número que está escrito na tela, com uma casa: 9,96% aparece "10,0%" e conta como 10.
 * @param {number | null | undefined} margem
 */
export function chegaNaMinima(margem, minima = MARGEM_MINIMA) {
  return margem != null && Number(Number(margem).toFixed(1)) >= minima;
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DIA_MES = `(\\d{1,2})\\s*/\\s*(${MESES.join("|")})[a-zç]*`;
const RE_FAIXA = new RegExp(`^(?:de\\s+)?(\\d{1,2})(?:\\s*/\\s*(${MESES.join("|")})[a-zç]*)?\\s+a\\s+${DIA_MES}`, "i");
const RE_DIA = new RegExp(`^(at[ée]\\s+|a partir de\\s+|desde\\s+)?${DIA_MES}`, "i");
const numeroDoMes = (m) => MESES.indexOf(String(m).toLowerCase());

/**
 * "25 a 28/dez", "21/dez a 11/jan", "27/nov das 12 h às 0 h" → começo e fim
 * (ms). A tela não diz o ano: vale o que deixa o período mais perto de hoje
 * ("5 a 18/jan" lido em 25/dez é janeiro que vem).
 *
 * @returns {{ inicio: number, fim: number } | null}
 */
export function lerPeriodo(texto, hoje = new Date()) {
  const t = String(texto || "").replace(/\s+/g, " ").trim();
  let d1, m1, d2, m2, aberto = "";
  const faixa = t.match(RE_FAIXA);
  if (faixa) {
    d2 = Number(faixa[3]); m2 = numeroDoMes(faixa[4]);
    d1 = Number(faixa[1]); m1 = faixa[2] ? numeroDoMes(faixa[2]) : m2;
  } else {
    const dia = t.match(RE_DIA);
    if (!dia) return null;
    d1 = d2 = Number(dia[2]); m1 = m2 = numeroDoMes(dia[3]);
    if (dia[1]) aberto = /^at/i.test(dia[1]) ? "inicio" : "fim";
  }
  const agora = hoje.getTime();
  let perto = null;
  for (const ano of [hoje.getFullYear() - 1, hoje.getFullYear(), hoje.getFullYear() + 1]) {
    const inicio = new Date(ano, m1, d1).getTime();
    const fim = new Date(ano + (m2 < m1 ? 1 : 0), m2, d2, 23, 59, 59, 999).getTime();
    const distancia = agora < inicio ? inicio - agora : agora > fim ? agora - fim : 0;
    if (!perto || distancia < perto.distancia) perto = { inicio, fim, distancia };
  }
  return { inicio: aberto === "inicio" ? -Infinity : perto.inicio, fim: aberto === "fim" ? Infinity : perto.fim };
}

/** A promoção vale hoje? "semData" é a que não diz quando (oferta relâmpago: o ML escolhe o horário). */
export function quandoVale(periodo, hoje = new Date()) {
  const p = lerPeriodo(periodo, hoje);
  if (!p) return "semData";
  if (p.inicio > hoje.getTime()) return "depois";
  return p.fim < hoje.getTime() ? "passou" : "agora";
}

/** ms → "5/jan" */
export function diaMes(ms) {
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  return `${d.getDate()}/${MESES[d.getMonth()]}`;
}

/**
 * O cabeçalho de uma promoção, a partir dos textos da coluna 1 — UM POR NÓ da
 * página, na ordem. Ler o texto corrido falhava nas promoções recolhidas em
 * "Conferir mais promoções": ali o navegador cola tudo ("5 a 18/janPROGRAMADA"),
 * o status sumia e o nome saía repetido.
 *
 * @param {string[]} textos
 * @param {string} botoes  os textos dos botões desta promoção
 */
export function lerCabecalho(textos, botoes = "") {
  let status = "";
  let periodo = "";
  const partes = [];
  for (const bruto of textos || []) {
    const t = String(bruto || "").replace(/\s+/g, " ").trim();
    if (!t || /^nova proposta!?$/i.test(t)) continue;
    if (/^(ativa|programada)$/i.test(t)) status = status || t.toLowerCase();
    else if (!periodo && (RE_FAIXA.test(t) || RE_DIA.test(t))) periodo = t;
    else if (partes[partes.length - 1] !== t) partes.push(t);
  }
  const titulo = partes.join(" ").replace(/\s*\b(ATIVA|PROGRAMADA)\b/g, "").trim();
  const situacao = status || situacaoDaPromocao(partes.join(" "), botoes);
  return {
    titulo,
    periodo,
    situacao,
    competitividade: /competitividade/i.test(titulo),
    relampago: /rel[âa]mpago/i.test(titulo),
  };
}

/** Tarifa de venda no detalhe do ⓘ ("Tarifa de venda** Clássico -R$ 4,19"), já com a redução da campanha. */
export function tarifaDoDetalhe(texto) {
  const t = String(texto || "").replace(/\s+/g, " ");
  const i = t.search(/Tarifa de venda/i);
  if (i < 0) return null;
  const resto = t.slice(i);
  const fim = resto.search(/Custo de envio|Você recebe/i);
  const m = (fim >= 0 ? resto.slice(0, fim) : resto).match(/-\s*R\$\s*([\d.]+(?:,\d{1,2})?)/);
  return m ? Number(m[1].replace(/\./g, "").replace(",", ".")) : null;
}

/** "**Você tem uma redução de R$ 6,29 aplicada aos seus custos." → 6.29; sem redução, 0. */
export function reducaoDoDetalhe(texto) {
  const m = String(texto || "").replace(/\s+/g, " ").match(/redução de\s*R\$\s*([\d.]+(?:,\d{1,2})?)/i);
  return m ? Number(m[1].replace(/\./g, "").replace(",", ".")) : 0;
}

/** O objeto JSON que começa no primeiro "{" do texto, ou null. Depois dele o ML põe outros comandos. */
function primeiroJson(texto) {
  const inicio = texto.indexOf("{");
  let fundo = 0;
  let aspas = false;
  for (let i = inicio; i >= 0 && i < texto.length; i++) {
    const c = texto[i];
    if (aspas) { if (c === "\\") i += 1; else if (c === '"') aspas = false; continue; }
    if (c === '"') aspas = true;
    else if (c === "{") fundo += 1;
    else if (c === "}" && --fundo === 0) {
      try { return JSON.parse(texto.slice(inicio, i + 1)); } catch { return null; }
    }
  }
  return null;
}

export const chaveDoDetalhe = (mlb, precoFinal, recebeML) => `${mlb}|${precoFinal}|${recebeML}`;

/**
 * Os dados que o ML manda junto com a página (`_n.ctx.r={…}`, num <script>),
 * pra quando ela é lida por fora (promocoes.js › lerPagina). Servem pra duas
 * coisas:
 *   - `detalhes`: tarifa e envio de cada promoção. Na tela eles estão no ⓘ, que
 *     só existe depois que o navegador monta a página; sem o envio não há troca
 *     pelo frete real, e a margem do anúncio de outra página sairia errada;
 *   - `ativas`: quantas promoções o próprio ML diz que estão ativas, pra
 *     conferir o que foi reconhecido pelos textos.
 *
 * @param {string} bloco  o texto do <script>
 * @returns {{ detalhes: Map<string, string>, ativas: number | null } | null}  detalhes: chaveDoDetalhe → o texto, como no ⓘ
 */
export function dadosDaPagina(bloco) {
  const dados = primeiroJson(String(bloco || ""));
  if (!dados) return null;
  const detalhes = new Map();
  const status = [];
  const anda = (o, mlb) => {
    if (!o || typeof o !== "object") return;
    if (typeof o.itemStatus === "string" && !o.isCoupon) status.push(o.itemStatus);
    const dono = typeof o.itemId === "string" ? o.itemId : mlb;
    const d = o.detail;
    if (d && Array.isArray(d.costs) && d.summary) {
      const preco = d.costs.find((c) => c.id === "price");
      const texto = [...d.costs.flatMap((c) => [c.label, c.value]), d.summary.label, d.summary.value, ...(d.descriptions || [])].join(" ");
      detalhes.set(chaveDoDetalhe(dono, lerReais(preco && preco.value), lerReais(d.summary.value)), texto);
    }
    for (const v of Object.values(o)) anda(v, dono);
  };
  anda(dados, "");
  return { detalhes, ativas: status.length ? status.filter((s) => s === "active").length : null };
}

/**
 * O "você recebe" de uma promoção, com o envio da página trocado pelo frete
 * real do anúncio quando a diferença é grande (ajusteDeFrete).
 *
 * @param {{ recebeML: number|null, fretePagina: number|null, precoFinal: number|null }} c
 * @param {{ fretes?: [number, number | null, number][] } | null} item  o anúncio no Estoque do Dash
 */
export function recebeDeVerdade(c, item) {
  const freteReal = c ? freteNoDash(item, c.precoFinal) : null;
  if (!c || c.recebeML == null) return { recebe: null, ajuste: 0, freteReal };
  const ajuste = ajusteDeFrete(c.fretePagina, freteReal);
  return { recebe: Math.round((c.recebeML + ajuste) * 100) / 100, ajuste, freteReal };
}

/**
 * Lucro e margem de uma promoção da tela, ou null (sem custo, sem cadastro, sem número).
 * @param {Promocao} c
 * @param {ItemDoDash | null} item
 * @returns {Conta | null}
 */
export function contaDaPromocao(c, item) {
  if (!item || !c || c.precoFinal == null) return null;
  const { recebe, ajuste } = recebeDeVerdade(c, item);
  if (recebe == null) return null;
  const r = margemDaPromocao({ recebe, precoFinal: c.precoFinal, custo: item.custo, impostoPct: item.impostoPct });
  return r ? { ...r, recebe, ajuste } : null;
}

/**
 * O que as promoções de uma linha mostram do custo de vender: a tarifa CHEIA
 * (sem a redução das campanhas do ML, em fração do preço) e o envio em cada
 * preço. É o que descontoProprio precisa. A extensão guarda por anúncio, pro
 * dia em que o ML não oferecer nada — é quando o desconto próprio mais importa,
 * e a linha não traz número nenhum.
 *
 * @param {Promocao[]} caixas
 * @returns {Amostra | null}
 */
export function amostraDaLinha(caixas) {
  const lidas = (caixas || []).filter((c) => c.precoFinal > 0 && c.tarifa != null && c.fretePagina != null);
  if (!lidas.length) return null;
  const semReducao = lidas.filter((c) => !(c.reducao > 0));
  const tarifa = Math.max(...(semReducao.length ? semReducao : lidas).map((c) => (c.tarifa + (c.reducao || 0)) / c.precoFinal));
  return { tarifa: Math.round(tarifa * 10000) / 10000, pontos: lidas.map((c) => ({ preco: c.precoFinal, frete: c.fretePagina })) };
}

const pontoMaisPerto = (pontos, preco) => pontos.reduce((a, b) => (Math.abs(b.preco - preco) < Math.abs(a.preco - preco) ? b : a));

/**
 * O envio já visto no preço mais perto deste, pra promoção que veio sem o detalhe.
 * @param {Amostra | null} amostra
 * @param {number | null} preco
 */
export function freteDaAmostra(amostra, preco) {
  return amostra && amostra.pontos.length && preco > 0 ? pontoMaisPerto(amostra.pontos, preco).frete : null;
}

/**
 * ATÉ QUANTO DÁ PRA BAIXAR num desconto próprio sem furar a margem mínima.
 *
 * Desconto próprio paga a tarifa cheia e o envio da faixa de preço em que cair.
 * Em cada envio visto, o piso é (custo + envio) ÷ (1 − tarifa − imposto −
 * mínima); vale o piso cujo preço cai perto de onde aquele envio foi visto. Na
 * dúvida entre dois, o mais alto (erra pro lado seguro).
 *
 * Sai em % inteiro, arredondado pra baixo, que é como se cria o desconto.
 *
 * @param {Amostra | null} amostra
 * @param {ItemDoDash | null} item
 * @param {number | null} precoCheio
 * @returns {{ cabe: true, pct: number, preco: number } | { cabe: false } | null}  null = sem os números pra calcular
 */
export function descontoProprio(amostra, item, precoCheio, minima = MARGEM_MINIMA) {
  const custo = Number(item && item.custo);
  if (!amostra || !amostra.pontos.length || !(precoCheio > 0) || !(custo >= CUSTO_MINIMO)) return null;
  const sobra = 1 - amostra.tarifa - (Math.max(Number(item.impostoPct) || 0, 0) + minima) / 100;
  if (!(sobra > 0)) return { cabe: false };
  const pontos = amostra.pontos.map((p) => ({ preco: p.preco, frete: p.frete - recebeDeVerdade({ recebeML: 0, fretePagina: p.frete, precoFinal: p.preco }, item).ajuste }));
  const pisos = [...new Set(pontos.map((p) => p.frete))].map((frete) => ({ frete, preco: (custo + frete) / sobra }));
  const batem = pisos.filter((p) => pontoMaisPerto(pontos, p.preco).frete === p.frete);
  const piso = Math.max(...(batem.length ? batem : pisos).map((p) => p.preco));
  const pct = Math.floor((1 - piso / precoCheio) * 100 + 1e-9);
  if (pct < 1) return { cabe: false };
  return { cabe: true, pct, preco: Math.round(precoCheio * (100 - pct)) / 100 };
}

const maiorPor = (lista, campo) => lista.reduce((m, o) => (!m || o.conta[campo] > m.conta[campo] ? o : m), null);

/**
 * A promoção ativa deixa menos que a mínima (com mais de uma ativa, a pior), e como voltar.
 * @typedef {object} Abaixo
 * @property {Promocao} caixa
 * @property {Conta} conta
 * @property {{ caixa: Promocao, conta: Conta, quando: string } | null} melhor  oferta do ML que já vale, deixa a mínima e rende mais por venda
 * @property {ReturnType<typeof descontoProprio>} desconto
 */

/**
 * O que a aba deve dizer de um anúncio.
 *
 * @typedef {object} Analise
 * @property {"ativa" | "semPromo" | "pausado" | "naoLido"} estado
 *   "pausado": não está à venda, não precisa de promoção. "naoLido": a tela não
 *   deu certeza (ainda carregando, ou mudou de formato).
 *
 * Com promoção ativa:
 * @property {Promocao} [ativa]
 * @property {Conta | null} [conta]  a da ativa; null sem custo no Dash
 * @property {boolean} [semNumeros]  a ativa está sem preço ou sem "Você recebe": não dá pra dizer nada dela
 * @property {Abaixo | null} [abaixo]
 * @property {{ caixa: Promocao, ganho: number, difPreco: number, comeca: string } | null} [margemMaior]
 *   outra de preço parecido que paga mais; `comeca` ("1/jan") quando ela ainda não está valendo
 * @property {{ caixa: Promocao, conta: Conta | null, perda: number, comeca: string, vale: boolean } | null} [proposta]
 *   a de competitividade: quanto se perde por venda, e se ainda deixa a mínima
 *
 * Sem promoção ativa:
 * @property {number} [ofertas]  quantas o ML oferece agora
 * @property {{ caixa: Promocao, conta: Conta, quando: string } | null} [melhor]  a de maior lucro entre as que deixam a mínima
 * @property {{ caixa: Promocao, conta: Conta } | null} [maisPerto]  nenhuma deixa: a de maior margem
 * @property {boolean} [semCusto]
 * @property {ReturnType<typeof descontoProprio>} [desconto]
 * @property {{ caixa: Promocao, inicio: number } | null} [proxima]  a programada que começa primeiro
 */

/**
 * @param {{ caixas: Promocao[], precoCheio?: number | null, vazia?: boolean, carregando?: boolean, pausado?: boolean, amostra?: Amostra | null }} a
 *   `vazia`: o ML diz que não há promoção nenhuma; `amostra`: a guardada de outro dia, pra quando a linha não traz número
 * @param {ItemDoDash | null} [item]
 * @returns {Analise}
 */
export function analisarAnuncio(a, item = null, hoje = new Date(), minima = MARGEM_MINIMA) {
  const caixas = a.caixas || [];
  if (a.pausado) return { estado: "pausado" };
  const ativa = caixas.find((c) => c.situacao === "ativa");
  if (ativa) {
    return {
      estado: "ativa",
      ativa,
      conta: contaDaPromocao(ativa, item),
      semNumeros: caixas.some((c) => c.situacao === "ativa" && (c.precoFinal == null || c.recebeML == null)),
      abaixo: ativaAbaixo(a, item, hoje, minima),
      ...compararComAtiva(ativa, caixas, item, hoje, minima),
    };
  }
  // Uma caixa que não deu pra entender pode ser a ativa com outro nome: aí não se afirma nada.
  const entendi = (a.vazia || caixas.length > 0) && !caixas.some((c) => c.situacao === "outra");
  if (a.carregando || !entendi) return { estado: "naoLido" };

  const ofertas = ofertasDoML(caixas, item, hoje);
  const comConta = ofertas.filter((o) => o.conta);
  const servem = comConta.filter((o) => chegaNaMinima(o.conta.margem, minima));
  // O anúncio está sem promoção HOJE: a que já vale resolve; a que só começa depois, só se não houver outra.
  const agora = servem.filter((o) => o.quando === "agora");
  const programadas = caixas.filter((c) => c.situacao === "programada")
    .map((c) => ({ caixa: c, inicio: lerPeriodo(c.periodo, hoje)?.inicio ?? Infinity }))
    .sort((x, y) => x.inicio - y.inicio);
  return {
    estado: "semPromo",
    ofertas: ofertas.length,
    melhor: maiorPor(agora.length ? agora : servem, "lucro"),
    maisPerto: servem.length ? null : maiorPor(comConta, "margem"),
    semCusto: !(Number(item && item.custo) >= CUSTO_MINIMO),
    desconto: descontoProprio(amostraDaLinha(caixas) || a.amostra || null, item, a.precoCheio, minima),
    proxima: programadas[0] || null,
  };
}

/** As ofertas do ML que valem hoje ou ainda vão começar, com a conta de cada uma. */
function ofertasDoML(caixas, item, hoje) {
  return caixas.filter((c) => c.situacao === "oferecida")
    .map((c) => ({ caixa: c, conta: contaDaPromocao(c, item), quando: quandoVale(c.periodo, hoje) }))
    .filter((o) => o.quando !== "passou");
}

/** @returns {Abaixo | null} */
function ativaAbaixo(a, item, hoje, minima) {
  const pior = a.caixas.filter((c) => c.situacao === "ativa")
    .map((c) => ({ caixa: c, conta: contaDaPromocao(c, item) }))
    .filter((o) => o.conta && !chegaNaMinima(o.conta.margem, minima))
    .reduce((m, o) => (!m || o.conta.margem < m.conta.margem ? o : m), null);
  if (!pior) return null;
  const { caixa, conta } = pior;
  const trocas = ofertasDoML(a.caixas, item, hoje)
    .filter((o) => o.quando === "agora" && o.conta && chegaNaMinima(o.conta.margem, minima) && o.conta.lucro > conta.lucro);
  const d = descontoProprio(amostraDaLinha(a.caixas) || a.amostra || null, item, a.precoCheio, minima);
  return {
    caixa,
    conta,
    melhor: maiorPor(trocas, "lucro"),
    // Preço menor que o de hoje só deixaria mais se o envio barateasse no caminho: isso a tela não garante.
    desconto: d && d.cabe && d.preco <= caixa.precoFinal ? null : d,
  };
}

function compararComAtiva(ativa, caixas, item, hoje, minima) {
  let margemMaior = null;
  let proposta = null;
  const impostoPct = item ? item.impostoPct : 0;
  const ra = recebeDeVerdade(ativa, item).recebe;
  if (ativa.precoFinal == null || ra == null) return { margemMaior, proposta };
  for (const c of caixas) {
    if (c === ativa || c.situacao !== "oferecida" || c.precoFinal == null) continue;
    const rc = recebeDeVerdade(c, item).recebe;
    const quando = quandoVale(c.periodo, hoje);
    if (rc == null || quando === "passou") continue;
    const comeca = quando === "depois" ? diaMes(lerPeriodo(c.periodo, hoje).inicio) : "";
    const op = oportunidadeDeMargem({ precoFinal: ativa.precoFinal, recebe: ra }, { precoFinal: c.precoFinal, recebe: rc }, impostoPct);
    if (op && (!margemMaior || op.ganho > margemMaior.ganho)) margemMaior = { caixa: c, ganho: op.ganho, difPreco: op.difPreco, comeca };
    if (!c.competitividade) continue;
    const conta = contaDaPromocao(c, item);
    const perda = (ra - rc) - (ativa.precoFinal - c.precoFinal) * (Math.max(Number(impostoPct) || 0, 0) / 100);
    const p = { caixa: c, conta, perda, comeca, vale: !!conta && chegaNaMinima(conta.margem, minima) };
    if (!proposta || (conta && (!proposta.conta || conta.margem > proposta.conta.margem))) proposta = p;
  }
  return { margemMaior, proposta };
}

const nomeDa = (c) => c.titulo || "promoção sem nome";
const emPorcento = (n) => pct(n).replace(",0%", "%");

/** '"Com redução de tarifas": R$ 75,00, margem 22,7%, lucro R$ 17,00 · até 24/jan' */
function descreverOferta({ caixa, conta, quando }, hoje) {
  const periodo = lerPeriodo(caixa.periodo, hoje);
  const quandoTexto = quando === "depois" ? ` · só começa em ${diaMes(periodo.inicio)}`
    : quando === "semData" ? (caixa.relampago ? " · dura poucas horas" : "")
      : Number.isFinite(periodo.fim) ? ` · até ${diaMes(periodo.fim)}` : "";
  return `"${nomeDa(caixa)}": ${reais(caixa.precoFinal)}, margem ${pct(conta.margem)}, lucro ${reais(conta.lucro)}${quandoTexto}`;
}

/**
 * As frases da promoção ativa que deixa menos que a mínima, iguais no topo, na linha e na lista.
 *
 * Falam em PREÇO, não em "diminua o desconto de 26% pra 25%": o ML arredonda o
 * desconto pra cima (26,04% aparece "27%"), e a frase não batia com a tela.
 *
 * @param {Abaixo} x
 * @returns {{ resumo: string, acao: string, extra: string }}
 */
export function frasesAbaixo({ caixa, conta, melhor, desconto }, hoje = new Date(), minima = MARGEM_MINIMA) {
  const min = emPorcento(minima);
  const resumo = `"${nomeDa(caixa)}" a ${reais(caixa.precoFinal)}: ${conta.lucro < 0
    ? `prejuízo de ${reais(-conta.lucro)} por venda (${pct(conta.margem)})`
    : `margem ${pct(conta.margem)}, lucro ${reais(conta.lucro)}`}`;
  // O desconto do próprio vendedor se corrige no lugar; de campanha do ML, a saída é sair.
  const proprio = /^desconto por porcentagem/i.test(caixa.titulo);
  const cabe = !!(desconto && desconto.cabe);
  const subir = cabe && `o preço final de ${reais(caixa.precoFinal)} pra ${reais(desconto.preco)} (${desconto.pct}% de desconto)`;
  const seu = cabe && `um desconto seu de até ${desconto.pct}% (${reais(desconto.preco)})`;
  if (melhor) return { resumo, acao: `Troque por ${descreverOferta(melhor, hoje)}`, extra: !cabe ? "" : proprio ? `Ou suba ${subir}` : `Ou ${seu}` };
  if (cabe) return { resumo, acao: proprio ? `Suba ${subir}: volta a deixar ${min}` : `Saia dela: ${seu} deixa ${min}`, extra: "" };
  const motivo = desconto ? `qualquer desconto neste anúncio já deixa menos de ${min}` : `abaixo de ${min} não compensa`;
  return { resumo, acao: `${proprio ? "Tire o desconto" : "Saia dela"}: ${motivo}`, extra: "" };
}

/**
 * As frases do anúncio sem promoção, iguais no topo, na linha e na lista.
 * @param {Analise} r  com estado "semPromo"
 */
export function frasesSemPromo(r, hoje = new Date(), minima = MARGEM_MINIMA) {
  const min = emPorcento(minima);
  let oferta;
  if (r.melhor) {
    oferta = `Entre em ${descreverOferta(r.melhor, hoje)}`;
  } else if (!r.ofertas) {
    oferta = "O ML não está oferecendo nenhuma promoção pra ele agora";
  } else if (!r.maisPerto) {
    oferta = r.semCusto ? "Sem custo no Estoque do Dash: não dá pra dizer qual oferta compensa"
      : "Não consegui ler os números das ofertas: confira na mão";
  } else {
    oferta = `Não entre nas ofertas do ML: nenhuma deixa ${min} (a melhor, "${nomeDa(r.maisPerto.caixa)}", deixa ${pct(r.maisPerto.conta.margem)})`;
  }
  const desconto = !r.desconto ? ""
    : r.desconto.cabe ? `Desconto seu: até ${r.desconto.pct}% (${reais(r.desconto.preco)}) ainda deixa ${min}`
      : `Desconto seu não cabe: qualquer um já deixa menos de ${min}`;
  const proxima = !r.proxima ? ""
    : `Já programada: ${nomeDa(r.proxima.caixa)}${Number.isFinite(r.proxima.inicio) ? `, começa em ${diaMes(r.proxima.inicio)}` : ""}`;
  return { oferta, desconto, proxima };
}
