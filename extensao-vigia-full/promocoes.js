/**
 * MARGEM NA PÁGINA DE PROMOÇÕES DO ML (content script).
 *
 * Em cada promoção da lista ("Com redução de tarifas", "Black Friday",
 * "Oferta relâmpago", "Nova proposta!"…) aparece, embaixo do "Você recebe":
 *
 *     Margem 19,8% · lucro R$ 4,23
 *
 * na cor do Dash (verde bate a meta do mês, amarelo abaixo, vermelho
 * prejuízo). Passando o mouse, a conta inteira. A conta está em
 * margem-promocao.js (testada); o custo e o imposto vêm do Dash pelo fundo
 * da extensão — o código da vigia nunca passa pela página do ML.
 *
 * ─── SEM PISCAR (15/12/2026) ─────────────────────────────────────────────
 *
 * A página é montada e remontada pelo ML a cada clique (abrir a linha,
 * "Alterar", trocar de promoção). Antes, as marcas eram refeitas 300 ms DEPOIS
 * da última mudança — e nesse meio-tempo o ML já tinha apagado ou empurrado a
 * marca: "clico na promoção, some a margem, dá uma bugada e volta" (dono).
 * Agora:
 *   - a passada roda no próximo quadro (requestAnimationFrame), que vem ANTES
 *     de o navegador pintar a tela: o que o ML apagou volta no mesmo quadro;
 *   - cada caixa guarda a SUA marca (WeakMap) e só reescreve o texto quando o
 *     número muda; caixa nova do ML ganha a marca no mesmo quadro;
 *   - a marca fica sempre no FIM da coluna "Você recebe": se o ML acrescenta
 *     uma linha depois dela, ela volta pro fim (não fica "mudando de lugar");
 *   - o destaque das oportunidades é um atributo (data-zxp-op), não uma
 *     classe: o ML reescreve a classe da caixa ao clicar e apagava o destaque;
 *   - lê a tela inteira primeiro e escreve depois (sem ler-escrever-ler, que
 *     obriga o navegador a recalcular a página a cada caixa);
 *   - enquanto o ML recarrega uma caixa (valores somem por um instante), a
 *     marca anterior continua lá em vez de sumir.
 *   - Os custos guardados aparecem na hora; o Dash é consultado depois e só o
 *     que mudou é redesenhado (antes, a cada 10 min a página esperava o Dash
 *     responder pra mostrar qualquer margem).
 *
 * ─── O QUE ELA AVISA, E O QUE ELA NÃO AFIRMA (25/12/2026) ────────────────
 *
 * O dono abriu esta aba com um anúncio sem promoção nenhuma e o topo dizia
 * "ZXP ✓". Eram três cegueiras: anúncio sem promoção ativa era pulado, a
 * proposta azul de competitividade nunca era lida, e só a página aberta era
 * conferida (ele estava na 2; o anúncio, na 1). Agora:
 *   - SEM PROMOÇÃO ATIVA: aviso no topo e uma faixa na linha, com a oferta do ML
 *     que compensa e o desconto próprio que ainda deixa 10%;
 *   - PROMOÇÃO ATIVA QUE DEIXA MENOS DE 10%: idem, com o que fazer pra voltar aos
 *     10%. O cupom da loja fica fora da conta (escolha do dono);
 *   - "Nova proposta para ganhar competitividade!": margem e quanto se perde por
 *     venda, sempre; só vira oportunidade se ainda sobrarem 10%;
 *   - a LOJA INTEIRA: as outras páginas da lista são lidas com um GET cada (a
 *     mesma página que o ML abriria), guardadas por 15 min;
 *   - o ML às vezes responde diferente por um instante: aviso de página que não
 *     está aberta só aparece (ou some) depois de visto igual em duas leituras;
 *   - "✓" só com todos os anúncios lidos e entendidos. Página que não abriu,
 *     tela em formato novo ou o filtro "Ver status" escondendo promoção: o
 *     topo diz o que falta conferir, em vez de dizer que está tudo certo.
 *
 * As regras estão em margem-promocao.js › analisarAnuncio (testadas); aqui é
 * só ler a tela e desenhar.
 *
 * Content script não pode ser módulo: a conta entra por import() dinâmico
 * (por isso margem-promocao.js está em web_accessible_resources).
 */
(async () => {
  const M = await import(chrome.runtime.getURL("margem-promocao.js"));
  const { APAGADA, C, COR_DA_MARGEM, DEGRADE, FONTE, chip, rgb } = await import(chrome.runtime.getURL("marca.js"));
  const LOGO = chrome.runtime.getURL("icone.png");
  const NOSSO = ".zxp-margem, .zxp-op-tag, .zxp-margem-modal, .zxp-faixa";
  /**
   * CADA PROMOÇÃO é uma caixa — e a "Nova proposta para ganhar competitividade!"
   * (fundo azul) é uma caixa DENTRO da ativa, com as próprias colunas. Ler "a
   * coluna 3 da caixa" pegava sempre a da ativa, e a proposta ficava sem margem.
   */
  const CAIXA = '.sc-list-collapsible-row__promotion-box, [class*="promotion-box__suggested-discount"]';

  let dados = null; // { itens: { MLB…: { nome, custo, impostoPct } }, metaMargem, em } | { erro }
  let versaoDados = 0; // muda quando os custos mudam: as marcas são redesenhadas no lugar
  let erroAgora = null; // falha ao atualizar com custos já na tela: mantém os números e avisa no botão

  const temItens = (d) => d && !d.erro && d.itens;

  /**
   * A extensão se recarregou (recarga.js) com esta página aberta: o que está
   * aqui é a versão antiga e não fala mais com o fundo. As margens já na tela
   * continuam certas; o botão avisa e recarrega a página no clique.
   */
  const extensaoTrocada = () => { try { return !chrome.runtime?.id; } catch { return true; } };

  async function carregar(forcar = false) {
    if (extensaoTrocada()) { atualizarBotao(); return; }
    // 1) O que já está guardado aparece na hora (mesmo se tiver mais de 10 min).
    if (!forcar && !dados) {
      try {
        const { custosCache } = await chrome.storage.local.get("custosCache");
        if (temItens(custosCache)) { dados = custosCache; versaoDados++; atualizarBotao(); agendar(); }
      } catch { /* sem cache: espera o Dash */ }
    }
    // 2) O fundo devolve o guardado se for recente, ou busca no Dash.
    const novo = await chrome.runtime.sendMessage({ tipo: "custos", forcar }).catch(() => ({ erro: "Extensão sem resposta — recarregue a página." }));
    if (novo && novo.erro && temItens(dados)) { erroAgora = novo.erro; atualizarBotao(); return; }
    erroAgora = null;
    if (!forcar && dados && novo && !novo.erro && novo.em === dados.em) { atualizarBotao(); return; }
    dados = novo;
    versaoDados++;
    atualizarBotao();
    agendar();
  }

  // ── Leitura da tela (só lê; nada aqui escreve na página) ──
  const texto = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");

  /**
   * Os textos de um pedaço da página, UM POR NÓ, na ordem, sem as nossas marcas.
   * É igual com a caixa aberta, recolhida ("Conferir mais promoções") ou numa
   * página lida por fora; o innerText cola tudo quando a caixa está recolhida
   * ("5 a 18/janPROGRAMADA") e o status não era reconhecido.
   */
  function textos(el) {
    const lista = [];
    const anda = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = anda.nextNode(); n; n = anda.nextNode()) {
      const t = n.data.replace(/\s+/g, " ").trim();
      if (t && !n.parentElement.closest(NOSSO)) lista.push(t);
    }
    return lista;
  }

  const caixaDe = (el) => el.parentElement && el.parentElement.closest(CAIXA);
  const colunaDe = (caixa, n) => [...caixa.querySelectorAll('[class*="promotion-box__column__"]')]
    .find((c) => caixaDe(c) === caixa && [...c.classList].some((k) => k.endsWith(`promotion-box__column__${n}`)));

  /**
   * Preço final da promoção: o PRIMEIRO texto da coluna 3. Ler o innerText da
   * coluna inteira colava o "R$ 57" com o "1 preço de atacado" do lado e dava
   * R$ 571 (Açaí, 23/11/2026).
   */
  const precoDaColuna = (col3) => {
    const el = col3.querySelector('[class*="column__line__text"]') || col3.querySelector('[class*="promotion-box__column__line"]');
    return M.lerReais(el ? el.textContent : textos(col3).join(" "));
  };

  /**
   * Os anúncios de uma página da lista: a da tela, ou outra baixada por fora
   * (lerPagina). Vai pela LINHA, não pela caixa: anúncio sem oferta nenhuma não
   * tem caixa, e é justamente o que mais precisa de aviso.
   *
   * `detalhes`: a tarifa e o envio de cada promoção, na página baixada (na tela,
   * estão no ⓘ de cada uma).
   */
  function lerTela(raiz = document, detalhes = null) {
    const linhas = [];
    for (const el of raiz.querySelectorAll(".sc-list-row")) {
      const desc = el.querySelector(".sc-list-description");
      const caixas = [...el.querySelectorAll(CAIXA)].filter((c) => c.closest(".sc-list-row") === el);
      const esqueleto = caixas.filter((c) => c.className.includes("--skeleton"));
      const a = {
        el,
        mlb: M.mlbDaLinha(texto(desc && desc.querySelector(".sc-list-description__id")) || texto(desc || el)),
        nome: texto(desc && desc.querySelector(".sc-list-description__title")) || (desc ? textos(desc)[0] : "") || "",
        sku: texto(desc && desc.querySelector(".sc-list-description__sku")).replace(/^SKU\s*/i, ""),
        precoCheio: M.lerReais(texto(desc && desc.querySelector(".sc-list-description__price-text"))),
        pausado: el.classList.contains("sc-list-row--inactive"),
        vazia: el.querySelector('[class*="empty-state-box"]') != null,
        carregando: esqueleto.length > 0,
        caixas: [],
      };
      if (!a.mlb && !caixas.length) continue; // linha que ainda está carregando
      for (const caixa of caixas) {
        if (esqueleto.includes(caixa)) continue;
        const col1 = colunaDe(caixa, 1);
        const col3 = colunaDe(caixa, 3);
        const col4 = colunaDe(caixa, 4);
        const botoes = [...caixa.querySelectorAll("button, a")].filter((b) => caixaDe(b) === caixa && !b.closest(NOSSO)).map(texto).join(" | ");
        const valor = col4 && col4.querySelector(".ps-total-charges-with-tooltip__value-container");
        const precoFinal = col3 ? precoDaColuna(col3) : null;
        const recebeML = col4 ? M.lerReais(valor ? valor.textContent : textos(col4).join(" ")) : null;
        // O detalhe do ⓘ (escondido na página): de onde saem a tarifa e o envio que o ML descontou.
        const detalhe = texto(col4 && col4.querySelector(".ps-simulator-detail-content"))
          || (detalhes && detalhes.get(M.chaveDoDetalhe(a.mlb, precoFinal, recebeML))) || "";
        a.caixas.push({
          el: caixa,
          col4: col4 || null,
          mlb: a.mlb,
          ...M.lerCabecalho(textos(col1 || caixa), botoes),
          precoFinal,
          recebeML,
          fretePagina: M.freteDoDetalhe(detalhe),
          tarifa: M.tarifaDoDetalhe(detalhe),
          reducao: M.reducaoDoDetalhe(detalhe),
        });
      }
      linhas.push(a);
    }
    const quantos = texto(raiz.querySelector(".sc-list-navbar-right__results-quantity")).match(/\d[\d.]*/);
    const paginasDaLista = [...raiz.querySelectorAll('[class*="andes-pagination__button"]')].map((b) => Number(texto(b))).filter((n) => n > 0);
    return { linhas, total: quantos ? Number(quantos[0].replace(/\./g, "")) : null, ultima: Math.max(1, ...paginasDaLista) };
  }

  /**
   * DUAS FONTES: o que reconheci pelos textos e o status que o ML manda nos dados
   * da página. Se o ML mudar a cara da promoção ativa, os textos dizem "nenhuma" e
   * os dados dizem 24: aí a leitura não serve, em vez de virar 24 avisos falsos.
   * Caixa que não entendi pode ser a que falta (o anúncio dela já é apontado).
   */
  const dadosDe = (doc) => {
    const bloco = [...doc.scripts].find((s) => s.textContent.includes('"costs"'));
    return bloco ? M.dadosDaPagina(bloco.textContent) : null;
  };
  const quantas = (linhas, situacao) => linhas.flatMap((a) => a.caixas).filter((c) => c.situacao === situacao).length;
  function bate(linhas, extra) {
    if (!extra || extra.ativas == null) return true;
    const ativas = quantas(linhas, "ativa");
    return ativas <= extra.ativas && extra.ativas <= ativas + quantas(linhas, "outra");
  }
  let conferiDados = false; // só na abertura: depois, os dados não acompanham o que muda na tela
  let naoBate = false;

  /**
   * "Ver status (3)" escolhe QUAIS promoções aparecem em cada linha (Ativas,
   * Programadas, Elegíveis). Com "Ativas" desmarcado nenhuma linha mostra a
   * ativa, e a loja inteira pareceria sem promoção (conferido: 24 ativas viram
   * 0). Com qualquer uma escondida, a tela não serve pra concluir nada.
   */
  let statusTodos = 3;
  function escondePromocoes() {
    // Linha em que o filtro escondeu tudo: o ML põe no lugar um aviso com esta classe.
    if (document.querySelector('.sc-list-row [class*="display-options-empty-state"]')) return true;
    const b = [...document.querySelectorAll(".sc-quick-filter__dropdown-trigger")].find((x) => /^Ver status/i.test(texto(x)));
    const marcados = b && texto(b).match(/\((\d+)\)/);
    if (!marcados) return false;
    statusTodos = Math.max(statusTodos, Number(marcados[1]));
    return Number(marcados[1]) < statusTodos;
  }

  // ── A loja inteira: a página da tela mais as outras, lidas por fora ──
  const VALE_POR = 15 * 60000; // página lida há menos que isso não é pedida de novo
  const VALE_NA_TELA = 30 * 60000; // com a aba aberta e parada na sua frente
  const POR_PAGINA = 25;
  const LIMITE_PAGINAS = 20;
  const GUARDADO = "zxpPromos";
  const paginas = new Map(); // nº → { em, total, ultima, tela, anuncios, mudou, mexida }
  let totalDaLoja = null; // o total e a última página, na leitura mais nova
  let ultimaPagina = 1;
  let conferindo = false;
  let lendoDeNovo = false; // a leitura de agora é pra confirmar
  let erroPaginas = null; // { n, texto } da página que não abriu
  let falhou = false; // alguma leitura da última volta deu errado
  let ultimaTentativa = 0;
  const horarios = []; // das leituras por fora que ninguém pediu

  const naAba = () => /\/anuncios\/lista\/promos/.test(location.pathname);
  /** O nº da página da lista completa que está na tela; null com busca, filtro ou outra ordem. */
  function paginaNaTela() {
    const q = new URLSearchParams(location.search);
    if (["search", "filters", "sort", "calendarFilter"].some((k) => q.get(k))) return null;
    return Number(texto(document.querySelector(".andes-pagination__button--current"))) || Number(q.get("page")) || 1;
  }
  const quantasPaginas = () => Math.min(LIMITE_PAGINAS, Math.max(ultimaPagina, totalDaLoja ? Math.ceil(totalDaLoja / POR_PAGINA) : 1));
  /** Anúncios diferentes: a lista muda de ordem, e um que trocou de página entre duas leituras aparece duas vezes. */
  const lidos = () => new Set([...paginas].flatMap(([n, g]) => g.anuncios.map((a, i) => a.mlb || `${n}/${i}`))).size;
  const temTodos = () => totalDaLoja != null && lidos() >= totalDaLoja;
  /** Lida com outro total: entrou ou saiu anúncio depois, e a lista toda andou. */
  const velha = (n) => { const g = paginas.get(n); return !!g && g.total != null && g.total !== totalDaLoja; };
  const paginasQueFaltam = () => Array.from({ length: quantasPaginas() }, (_, i) => i + 1).filter((n) => (paginas.has(n) ? velha(n) : !temTodos()));
  const lojaCompleta = () => temTodos() && !paginasQueFaltam().length;
  let relida = false; // nesta volta já reli as guardadas por causa de anúncio que trocou de página
  const faltouAnuncio = () => totalDaLoja != null && !temTodos() && !relida;
  function guardarPagina(n, g) {
    paginas.set(n, g);
    const nova = [...paginas.values()].filter((x) => x.total != null).reduce((a, b) => (a && a.em >= b.em ? a : b), null);
    if (nova) { totalDaLoja = nova.total; ultimaPagina = nova.ultima; }
  }

  /** Cópia sem os elementos da tela: é o que se guarda de uma página que não está aberta. */
  const semTela = (a) => ({ ...a, el: null, caixas: a.caixas.map((c) => ({ ...c, el: null, col4: null })) });
  const assinar = (anuncios) => JSON.stringify(anuncios
    .map((a) => [a.mlb, a.precoCheio, a.pausado, a.caixas.map((c) => [c.situacao, c.titulo, c.periodo, c.precoFinal, c.recebeML])])
    .sort((x, y) => String(x[0]).localeCompare(String(y[0]))));

  /**
   * A leitura nova diz a mesma coisa que está na tela? De vez em quando o ML manda
   * a página sem parte das propostas azuis (25/12/2026: vieram 3 de 10, e as 10 em
   * todas as leituras seguintes). Faltar proposta não quer dizer que ele mudou algo.
   */
  function mesmaPagina(tela, nova) {
    const azuis = (l) => l.flatMap((a) => a.caixas.filter((c) => c.competitividade).map((c) => `${a.mlb}|${c.precoFinal}|${c.recebeML}`));
    const resto = (l) => assinar(l.map((a) => ({ ...a, caixas: a.caixas.filter((c) => !c.competitividade) })));
    const naTela = new Set(azuis(tela));
    return resto(tela) === resto(nova) && azuis(nova).every((k) => naTela.has(k));
  }

  /**
   * DUAS LEITURAS IGUAIS ANTES DE AFIRMAR (25/12/2026). De vez em quando o ML
   * responde diferente por um instante: numa leitura uma meia apareceu "pagando
   * mais", e nas 36 seguintes não. Então:
   *   - aviso de página que NÃO está aberta só aparece, ou some, depois de visto
   *     igual em duas leituras. O confirmado fica guardado: enquanto os números
   *     forem os mesmos, não custa leitura a mais;
   *   - na página aberta vale o que está na tela, na hora, e uma leitura por fora
   *     confirma. "O ML mudou esta página" também só com duas leituras iguais.
   */
  let certos = {}; // MLB → o anúncio com aviso, como foi visto igual em duas leituras
  const desistidos = new Set(); // lidos três vezes sem duas iguais
  const assinarUm = (a) => JSON.stringify([a.precoCheio, a.pausado, a.caixas.map((c) => [c.situacao, c.periodo, c.precoFinal, c.recebeML])]);
  const analisar = (a) => M.analisarAnuncio(a, a.mlb && temItens(dados) ? dados.itens[a.mlb] : null);
  /** Sem os custos do Dash só se sabe quem está sem promoção: até o imposto da diferença entre duas ofertas vem de lá. */
  const pedeAviso = (r) => r.estado === "semPromo" || (temItens(dados) && !!(r.abaixo || r.margemMaior || (r.proposta && r.proposta.vale)));
  const certo = (a) => certos[a.mlb] === assinarUm(a);
  /** `duvida`: a leitura anterior dizia outra coisa dele. */
  const incerto = (a) => !!a.mlb && !certo(a) && (a.duvida || pedeAviso(analisar(a))) && !desistidos.has(assinarUm(a));
  /** Página com aviso por confirmar. A que mudou com ela aberta (`mexida`) não: foi você mexendo, e o ML por trás pode estar atrasado. */
  const incerta = (n) => { const g = paginas.get(n); return !!g && !g.mexida && n <= quantasPaginas() && g.anuncios.some(incerto); };
  const faltaConfirmar = () => [...paginas.keys()].some(incerta);
  const faltaLer = () => paginasQueFaltam().length > 0 || faltouAnuncio() || faltaConfirmar();

  /** Compara uma leitura com as anteriores da mesma página: o que tem (ou tinha) aviso e veio igual está confirmado. */
  function confirmar(anuncios, anteriores) {
    let novo = false;
    for (const a of anuncios) {
      const antes = anteriores.filter((v) => v.mlb && v.mlb === a.mlb);
      if (!pedeAviso(analisar(a)) && !antes.some((v) => v.duvida || pedeAviso(analisar(v)))) continue;
      const s = assinarUm(a);
      if (!antes.some((v) => assinarUm(v) === s)) a.duvida = true;
      else if (certos[a.mlb] !== s) { certos[a.mlb] = s; novo = true; }
    }
    if (novo) try { chrome.storage.local.set({ promosCertos: certos }).catch(() => {}); } catch { /* extensão trocada */ }
  }

  function guardarTela(lida, n) {
    if (n != null) {
      if (erroPaginas && erroPaginas.n === n) { erroPaginas = null; falhou = false; } // a que não abria está na tela
      const tela = `${lida.total}|${assinar(lida.linhas)}`;
      const g = paginas.get(n);
      const mesma = !!g && g.tela === tela;
      // O ML já tem outra versão desta página, lida depois que ela abriu: vale a mais nova.
      if (!(mesma && g.mudou)) {
        const quando = mesma ? { em: g.em, total: g.total, ultima: g.ultima } : { em: Date.now(), total: lida.total, ultima: lida.ultima };
        guardarPagina(n, { ...quando, tela, anuncios: lida.linhas, mexida: !!(g && g.tela) && (g.mexida || !mesma) });
      }
    } else {
      // Lista filtrada não é uma página da loja, mas o que está na tela é mais novo que o guardado.
      for (const a of lida.linhas) {
        for (const g of paginas.values()) {
          const i = g.anuncios.findIndex((x) => x.mlb && x.mlb === a.mlb);
          if (i >= 0) g.anuncios[i] = a;
        }
      }
    }
    for (const g of paginas.values()) g.anuncios = g.anuncios.map((a) => (a.el && !a.el.isConnected ? semTela(a) : a));
  }

  const CONFIRMAR = "confirmar";
  /**
   * Lê a página n por fora. `vistas` são as leituras dela feitas agora há pouco.
   * Devolve o motivo pra ler de novo, ou "" se já dá pra confiar: CONFIRMAR (está
   * guardada, com aviso visto uma vez só) ou o defeito da resposta (não guardou).
   */
  async function lerPagina(n, vistas) {
    const telaAntes = paginas.get(n)?.tela;
    let r;
    try {
      r = await fetch(`${location.origin}${location.pathname}?page=${n}`, { cache: "no-store", signal: AbortSignal.timeout(25000) });
    } catch { throw new Error("o ML não respondeu"); }
    if (!r.ok) throw new Error(`o ML respondeu ${r.status}`);
    if (!/\/anuncios\/lista\/promos/.test(new URL(r.url).pathname)) throw new Error("o ML pediu login");
    const doc = new DOMParser().parseFromString(await r.text(), "text/html");
    const extra = dadosDe(doc);
    const lida = lerTela(doc, extra && extra.detalhes);
    const anuncios = lida.linhas.map(semTela);
    // Às vezes vem pela metade (25/12/2026: 20 das 25 linhas, num minuto em que o ML estava lento).
    const deviaTer = Math.ceil(lida.total / POR_PAGINA) === lida.ultima ? Math.min(POR_PAGINA, lida.total - POR_PAGINA * (n - 1)) : 0;
    const defeito = !anuncios.length ? "veio sem anúncios"
      : !bate(anuncios, extra) ? `reconheci ${quantas(anuncios, "ativa")} promoções ativas e o ML diz que são ${extra.ativas}`
        : anuncios.length < deviaTer ? `veio só com ${anuncios.length} dos ${deviaTer} anúncios dela` : "";
    if (defeito) { vistas.push({ anuncios: [], total: null }); return defeito; }

    const g = paginas.get(n);
    confirmar(anuncios, [g ? g.anuncios : [], ...vistas.map((v) => v.anuncios)].flat());
    const mesmoTotal = lida.total === totalDaLoja || totalDaLoja == null || vistas.some((v) => v.total === lida.total);
    const repetiu = vistas.some((v) => v.total === lida.total && mesmaPagina(v.anuncios, anuncios));
    vistas.push({ anuncios, total: lida.total });
    const instavel = "ele respondeu diferente a cada leitura";
    if (!mesmoTotal) return instavel;
    const nova = { em: Date.now(), total: lida.total, ultima: Math.max(lida.ultima, n), tela: "", anuncios };
    if (g && g.tela && n === paginaNaTela() && !escondePromocoes()) {
      if (g.tela !== telaAntes) return ""; // mudou na tela enquanto eu lia: a tela é mais nova
      const naTela = lerTela().linhas;
      const igual = mesmaPagina(naTela, anuncios);
      if (!igual && !repetiu) return instavel;
      guardarPagina(n, { ...g, ...nova, tela: g.tela, anuncios: igual ? naTela : anuncios, mudou: !igual });
    } else {
      guardarPagina(n, nova);
    }
    for (const k of [...paginas.keys()]) if (k > quantasPaginas() && k !== paginaNaTela()) paginas.delete(k); // a lista encolheu
    return incerta(n) ? CONFIRMAR : "";
  }

  /** Não deu pra confirmar (três leituras diferentes, ou o ML não respondeu): não insiste enquanto os números forem os de agora. */
  function desistir(n) {
    for (const a of paginas.get(n)?.anuncios || []) if (incerto(a)) desistidos.add(assinarUm(a));
  }

  async function conferirPaginas({ forcar = false, vale = VALE_POR } = {}) {
    if (conferindo || !naAba()) return;
    conferindo = true;
    erroPaginas = null;
    falhou = false;
    relida = false;
    ultimaTentativa = Date.now();
    if (forcar) desistidos.clear();
    let n = 1;
    let pediu = false;
    let seguidos = 0; // erros em sequência: com dois, o problema é geral e não adianta insistir
    const ler = async () => {
      const vistas = [];
      let falta;
      do {
        lendoDeNovo = vistas.length > 0 || incerta(n);
        agendar(); // o que já li aparece enquanto leio o resto
        if (pediu) await new Promise((ok) => setTimeout(ok, 400));
        pediu = true;
        if (!forcar) horarios.push(Date.now());
        falta = await lerPagina(n, vistas);
      } while (falta && vistas.length < 3);
      if (falta === CONFIRMAR) desistir(n);
      else if (falta) throw new Error(falta);
    };
    /** Página com erro não impede as outras. A que está aberta não vira aviso de erro: ela está na tela. */
    const tentar = async () => {
      try {
        await ler();
        seguidos = 0;
      } catch (e) {
        seguidos += 1;
        falhou = true;
        desistir(n);
        if (n !== paginaNaTela() && !erroPaginas) erroPaginas = { n, texto: String((e && e.message) || e) };
      }
    };
    try {
      for (; n <= quantasPaginas() && seguidos < 2; n++) {
        const g = paginas.get(n);
        if (g ? !forcar && Date.now() - g.em < vale && !incerta(n) && !velha(n) : temTodos()) continue;
        await tentar();
      }
      // Li todas e faltou anúncio: a lista mudou de ordem no meio. Relê, uma vez, as que estavam guardadas.
      if (!falhou && faltouAnuncio()) {
        relida = true;
        for (n = 1; n <= quantasPaginas() && seguidos < 2; n++) if (!(paginas.get(n)?.em >= ultimaTentativa)) await tentar();
      }
    } finally {
      conferindo = false;
      agendar();
    }
  }

  /** Sem ninguém pedir: só com a aba à vista, só o que falta, envelheceu ou precisa confirmar, e depois de um erro espera 10 min. */
  function conferirSozinho(vale = VALE_POR) {
    if (document.hidden || conferindo || extensaoTrocada()) return;
    if (falhou && Date.now() - ultimaTentativa < 10 * 60000) return;
    // Trava: o normal são 1 a 4 leituras. Se algo nunca ficar satisfeito, não fica batendo no ML.
    while (horarios.length && Date.now() - horarios[0] > 10 * 60000) horarios.shift();
    if (horarios.length >= 6 * quantasPaginas()) return;
    if (faltaLer() || [...paginas.values()].some((g) => Date.now() - g.em >= vale)) conferirPaginas({ vale });
  }
  let esperaConferir = 0;
  const agendarConferencia = () => {
    if (esperaConferir || conferindo || !faltaLer()) return;
    esperaConferir = setTimeout(() => { esperaConferir = 0; conferirSozinho(); }, 1200);
  };

  /** Da página 1 pra 2 (ou recarregando) não se lê tudo de novo: fica nesta aba do Chrome. */
  function guardarNaAba() {
    try {
      sessionStorage.setItem(GUARDADO, JSON.stringify({ v: 1, paginas: [...paginas].map(([n, g]) => [n, { em: g.em, total: g.total, ultima: g.ultima, tela: "", anuncios: g.anuncios.map(semTela) }]) }));
    } catch { /* sem espaço: só relê */ }
  }
  function lerDaAba() {
    try {
      const g = JSON.parse(sessionStorage.getItem(GUARDADO) || "null");
      if (!g || g.v !== 1) return;
      for (const [n, p] of g.paginas) if (Date.now() - p.em < VALE_POR) guardarPagina(n, p);
    } catch { /* guardado ilegível: relê */ }
  }

  // ── Marca de margem: uma por caixa, reaproveitada ──
  const marcas = new WeakMap(); // caixa → { el, assinatura }
  const abertos = new Set(); // contas abertas com um clique na marca (anúncio + preço)
  const BASE = "margin-top:6px;padding:3px 8px;border-radius:8px;font:600 12px/1.4 system-ui,-apple-system,sans-serif;display:inline-block;";

  function novaMarca() {
    const el = document.createElement("div");
    el.className = "zxp-margem";
    /**
     * Clicar abre a conta da promoção (pedido do dono, 25/11/2026): preço,
     * você recebe, custo, imposto e o resultado. Fica aberta mesmo se a lista
     * for redesenhada (a chave é o anúncio + o preço).
     */
    el.addEventListener("click", (e) => {
      const ctx = el.zxp;
      if (!ctx || !ctx.chave) return;
      e.preventDefault(); e.stopPropagation();
      if (abertos.has(ctx.chave)) abertos.delete(ctx.chave); else abertos.add(ctx.chave);
      ctx.desenhar();
    });
    return el;
  }

  function desenharMarca(el, promo) {
    el.zxp = null;
    el.title = "";
    const item = promo.mlb ? dados.itens[promo.mlb] : null;
    // O envio da página vira o frete real quando a diferença é grande (margem-promocao.js › ajusteDeFrete).
    const { recebe: recebeCerto, ajuste } = M.recebeDeVerdade(promo, item);
    const c = { ...promo, recebe: recebeCerto, ajusteFrete: ajuste, freteReal: item ? item.freteReal : null };
    if (!item) {
      el.textContent = "VX · anúncio sem cadastro no Estoque";
      el.style.cssText = BASE + "cursor:help;" + APAGADA;
      el.title = `${c.mlb || "MLB?"} não está ligado a nenhum produto do Estoque do Dash.`;
      return;
    }
    const { precoFinal, recebe } = c;
    const r = M.margemDaPromocao({ recebe, precoFinal, custo: item.custo, impostoPct: item.impostoPct });
    if (!r) {
      const estranho = M.custoSuspeito(item.custo);
      el.textContent = estranho ? `VX · custo ${M.reais(item.custo)} parece errado` : "VX · produto sem custo no Estoque";
      el.style.cssText = BASE + "cursor:help;" + APAGADA;
      el.title = `${item.nome}: ${estranho ? "o custo no Estoque do Dash está quase zero — corrija pra ver a margem." : "cadastre o custo no Estoque do Dash pra ver a margem."}`;
      return;
    }
    const meta = Number(dados.metaMargem) || 10;
    const st = M.statusDaMargem(r.margem, meta);
    el.style.cssText = BASE + `cursor:pointer;${chip(COR_DA_MARGEM[st])}`;
    const falta = M.repasseParaMeta(precoFinal, item.custo, item.impostoPct, meta);
    const chave = `${c.mlb}|${precoFinal}`;
    // Texto corrido ("− Custo R$ 13,00"): a coluna do ML é estreita, e rótulo e valor lado a lado eram cortados.
    const linhaConta = (rot, val, forte) => `<div style="${forte ? "font-weight:700;border-top:1px solid currentColor;margin-top:3px;padding-top:3px" : "font-weight:500"}">${rot} <b>${val}</b></div>`;
    const ajustado = !!c.ajusteFrete;
    const desenhar = () => {
      const aberto = abertos.has(chave);
      el.innerHTML = `<div>Margem ${M.pct(r.margem)} · lucro ${M.reais(r.lucro)} <span style="font-weight:500;opacity:.7">${aberto ? "▴" : "▾"}</span></div>`
        + (ajustado ? `<div style="font-weight:500;font-size:11px;opacity:.85">com frete real ${M.reais(c.freteReal)} (ML conta ${M.reais(c.fretePagina)})</div>` : "")
        + (aberto ? `<div style="margin-top:5px">`
          + linhaConta("Preço final", M.reais(precoFinal))
          + (ajustado
            ? linhaConta("Você recebe (ML)", M.reais(c.recebeML))
              + linhaConta(c.ajusteFrete > 0 ? "+ Frete a menos" : "− Frete a mais", M.reais(Math.abs(c.ajusteFrete)))
              + linhaConta("= Recebe de verdade", M.reais(recebe))
            : linhaConta("Você recebe", M.reais(recebe)))
          + linhaConta("− Custo", M.reais(item.custo))
          + linhaConta(`− Imposto ${M.pct(item.impostoPct)}`, M.reais(r.imposto))
          + linhaConta("= Lucro", M.reais(r.lucro), true)
          + `<div style="font-weight:500;opacity:.8;margin-top:3px">meta ${M.pct(meta)}${st !== "saudavel" && falta != null ? `<br>pra bater: receber ${M.reais(falta)}` : ""}</div>`
          + `</div>` : "");
    };
    el.zxp = { chave, desenhar };
    desenhar();
    el.title = [
      `${item.nome}`,
      ajustado
        ? `Você recebe ${M.reais(recebe)}: o ML mostra ${M.reais(c.recebeML)} descontando ${M.reais(c.fretePagina)} de envio, mas nas suas vendas reais deste anúncio o envio sai ${M.reais(c.freteReal)} (mediana)`
        : `Você recebe ${M.reais(recebe)} (o ML já tirou tarifa e envio)`,
      `− custo ${M.reais(item.custo)} (custo médio vigente, do Dash)`,
      `− imposto ${M.pct(item.impostoPct)} sobre ${M.reais(precoFinal)} = ${M.reais(r.imposto)}`,
      `= lucro ${M.reais(r.lucro)} · margem ${M.pct(r.margem)} do preço final`,
      `Meta do mês: ${M.pct(meta)}`,
      st !== "saudavel" && falta != null ? `Pra bater a meta neste preço, o "você recebe" teria de ser ${M.reais(falta)} (faltam ${M.reais(falta - recebe)}).` : "",
      "Clique pra abrir ou fechar a conta.",
    ].filter(Boolean).join("\n");
  }

  /** Nossas marcas sempre no fim da coluna, nesta ordem — mexe só se não estiverem. */
  function noFim(pai, nos) {
    const quer = nos.filter(Boolean);
    if (!quer.length) return;
    const atual = [...pai.childNodes].slice(-quer.length);
    if (quer.every((n, i) => atual[i] === n)) return;
    for (const n of quer) pai.appendChild(n);
  }

  // ── O que avisar ──
  /**
   * Tipos, na ordem em que aparecem: "semPromo" (nenhuma promoção ativa),
   * "abaixo" (a ativa deixa menos de 10%), "margem" (outra de preço parecido
   * paga mais que a ativa) e "comp" (proposta
   * de competitividade que ainda deixa 10%).
   */
  const ORDEM = { semPromo: 0, abaixo: 1, margem: 2, comp: 3 };
  /** Os que têm o que consertar ganham uma faixa na linha; os outros, só a etiqueta na promoção. */
  const temFaixa = (o) => o.tipo === "semPromo" || o.tipo === "abaixo";
  let achados = []; // [{ tipo, chave, a, r, pagina, linha, caixa, ganho }]
  let naoLidos = []; // anúncios em que a tela não deu certeza
  let aConfirmar = []; // com aviso, em página que não está aberta, vistos uma vez só
  let pausados = 0;
  let semConta = 0; // com promoção ativa e sem custo no Dash: não dá pra dizer a margem
  let telaParcial = false; // filtro "Ver status" escondendo promoções
  let indo = null; // navegação: { chave, i, saiu } — `saiu` = o anúncio da vez foi resolvido e deixou a lista
  const faixas = new Map(); // linha → { el, html, caixa }
  const tags = new WeakMap(); // caixa → { el, chave }
  const comDestaque = new Set(); // caixas com data-zxp-op ou etiqueta

  const nomeCurto = (a) => a.sku || a.nome.slice(0, 40) || a.mlb || "Anúncio";
  const numeroDo = (a) => (a.mlb ? `#${a.mlb.slice(3)}` : "");
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  /**
   * Todos os anúncios conhecidos, cada um com a página e a linha da tela (se
   * estiver aberta). O que mudou de página na lista entre duas leituras está
   * guardado nas duas: vale o da tela e, fora dela, o da leitura mais nova.
   */
  function anunciosDaLoja(linhas) {
    const naTela = new Map(linhas.filter((a) => a.mlb).map((a) => [a.mlb, a.el]));
    // Com promoção escondida, o ML reaproveita as caixas: a guardada pode estar mostrando outra. Só a linha vale.
    const uso = telaParcial ? semTela : (a) => a;
    const vistos = new Set();
    const todos = [];
    const aberta = paginaNaTela();
    for (const [pagina, g] of [...paginas].sort(([m, x], [n, y]) => (n === aberta) - (m === aberta) || y.em - x.em)) {
      for (const a of g.anuncios) {
        if (a.mlb && vistos.has(a.mlb)) continue;
        if (a.mlb) vistos.add(a.mlb);
        todos.push({ a: uso(a), pagina, linha: naTela.get(a.mlb) || a.el || null });
      }
    }
    // Lista filtrada antes de a loja toda ser lida: o que está na tela já vale.
    if (!telaParcial) for (const a of linhas) if (a.mlb && !vistos.has(a.mlb)) todos.push({ a, pagina: null, linha: a.el });
    return todos;
  }

  /** Tarifa e envio de cada anúncio, guardados pro dia em que o ML não oferecer nada pra ele (margem-promocao.js › amostraDaLinha). */
  let amostras = {};
  let esperaAmostras = 0;
  function guardarAmostra(a) {
    if (!a.mlb) return;
    const nova = M.amostraDaLinha(a.caixas);
    if (!nova) {
      a.amostra = amostras[a.mlb] || null;
      for (const c of a.caixas) if (c.fretePagina == null) c.fretePagina = M.freteDaAmostra(a.amostra, c.precoFinal);
      return;
    }
    if (JSON.stringify(nova) === JSON.stringify(amostras[a.mlb])) return;
    amostras[a.mlb] = nova;
    clearTimeout(esperaAmostras);
    esperaAmostras = setTimeout(() => { try { chrome.storage.local.set({ promosAmostras: amostras }).catch(() => {}); } catch { /* extensão trocada */ } }, 2000);
  }

  function procurar(todos) {
    achados = [];
    naoLidos = [];
    aConfirmar = [];
    pausados = 0;
    semConta = 0;
    for (const t of todos) {
      guardarAmostra(t.a);
      const r = analisar(t.a);
      if ((t.a.duvida || pedeAviso(r)) && !t.a.el && !certo(t.a)) { (t.a.mlb ? aConfirmar : naoLidos).push(t); continue; }
      const novo = (tipo, caixa, ganho) => achados.push({ ...t, tipo, r, caixa, ganho, chave: `${tipo}|${t.a.mlb}` });
      if (r.estado === "pausado") pausados += 1;
      else if (r.estado === "naoLido" || r.semNumeros || (naoBate && t.a.el && r.estado === "semPromo")) naoLidos.push(t);
      else if (r.estado === "semPromo") novo("semPromo", r.melhor ? r.melhor.caixa.el : null, 0);
      else if (temItens(dados)) {
        if (!r.conta) semConta += 1;
        const troca = r.abaixo && r.abaixo.melhor;
        if (r.abaixo) novo("abaixo", troca ? troca.caixa.el : null, -r.abaixo.conta.margem);
        // Um conselho por anúncio: se a faixa já diz por qual trocar, os outros dois não entram.
        if (r.margemMaior && !troca) novo("margem", r.margemMaior.caixa.el, r.margemMaior.ganho);
        const p = r.proposta;
        if (p && p.vale && !troca && !(r.margemMaior && r.margemMaior.caixa === p.caixa)) novo("comp", p.caixa.el, p.conta.margem);
        else if (p && !p.vale) t.recusada = p; // mostra a perda na linha, sem contar como oportunidade
      }
    }
    achados.sort((x, y) => ORDEM[x.tipo] - ORDEM[y.tipo] || (x.pagina ?? 0) - (y.pagina ?? 0) || y.ganho - x.ganho);
  }

  /** O que a faixa, o topo e a lista dizem: o problema, o que fazer e o resto. */
  function dizer(o) {
    if (o.tipo === "abaixo") {
      const { resumo, acao, extra } = M.frasesAbaixo(o.r.abaixo);
      return { titulo: `▼ PROMOÇÃO ATIVA ${o.r.abaixo.conta.lucro < 0 ? "DÁ PREJUÍZO" : "DEIXA MENOS DE 10%"} · ${resumo}`, resumo, acao, outras: [extra].filter(Boolean) };
    }
    const f = M.frasesSemPromo(o.r);
    // Sem os custos do Dash não dá pra escolher a oferta — e isso não é "sem custo no Estoque".
    if (!temItens(dados) && o.r.ofertas) f.oferta = dados && dados.erro ? `Sem os custos do Dash (${dados.erro}): não dá pra dizer qual oferta compensa` : "Buscando os custos no Dash pra dizer qual oferta compensa…";
    return { titulo: `⚠ SEM PROMOÇÃO ATIVA${o.a.precoCheio ? ` · vendendo a ${M.reais(o.a.precoCheio)}, preço cheio` : ""}`, resumo: "", acao: f.oferta, outras: [f.desconto, f.proxima].filter(Boolean) };
  }

  // Faixa na linha do anúncio com o que consertar: em cima das promoções, com o que fazer.
  function porFaixa(o) {
    let f = faixas.get(o.linha);
    if (!f) {
      const el = document.createElement("div");
      el.className = "zxp-faixa";
      f = { el, html: "", caixa: null };
      const dono = f;
      el.addEventListener("click", (e) => {
        if (!(e.target && e.target.dataset && e.target.dataset.acao === "oferta") || !dono.caixa) return;
        e.preventDefault(); e.stopPropagation();
        abrirLinha(() => dono.caixa).then((caixa) => { if (caixa) rolarAte(caixa); });
      });
      faixas.set(o.linha, f);
    }
    f.caixa = o.caixa;
    const t = dizer(o);
    const html = `<div class="zxp-faixa-tit">${esc(t.titulo)}</div>
      <div><b>${esc(t.acao)}</b>${o.caixa ? ' <button type="button" class="zxp-link" data-acao="oferta">Ver a oferta ↓</button>' : ""}</div>
      ${t.outras.map((x) => `<div>${esc(x)}</div>`).join("")}`;
    if (f.html !== html) { f.el.innerHTML = html; f.html = html; }
    // Entra no FIM e o CSS mostra em cima (order: -1). Como primeiro filho, se o ML ainda estivesse
    // montando a página, o React dele tomaria a faixa pela lista de promoções e escreveria dentro dela.
    noFim(o.linha.querySelector(".sc-list-collapsible-row") || o.linha, [f.el]);
    if (!o.linha.hasAttribute("data-zxp-aviso")) o.linha.setAttribute("data-zxp-aviso", "");
  }

  /** Etiqueta de uma caixa: o que ela é perto da ativa (ou, sem ativa, a que compensa). */
  function etiquetas(todos) {
    const lista = new Map();
    for (const o of achados) {
      if (!o.caixa) continue;
      if (temFaixa(o)) {
        const { conta } = (o.r.abaixo || o.r).melhor;
        lista.set(o.caixa, { tipo: "melhor", texto: `★ Compensa: sobra ${M.pct(conta.margem)}`, dica: "Das ofertas do ML pra este anúncio que deixam 10% ou mais, é a de maior lucro por venda." });
      } else if (o.tipo === "margem") {
        const { ativa, margemMaior: m } = o.r;
        lista.set(o.caixa, { tipo: "margem", texto: `▲ +${M.reais(m.ganho)} por venda vs. a ativa${comeca(m)}`, dica: `Ativa: ${M.reais(ativa.precoFinal)}, você recebe ${M.reais(ativa.recebeML)}.\nEsta: ${M.reais(m.caixa.precoFinal)}, você recebe ${M.reais(m.caixa.recebeML)}.\nLucro por venda sobe ${M.reais(m.ganho)} (já descontada a diferença de imposto).` });
      } else {
        const p = o.r.proposta;
        lista.set(o.caixa, { tipo: "comp", texto: `◆ ${difPorVenda(p.perda)}, ainda sobra ${M.pct(p.conta.margem)}${comeca(p)}`, dica: `O ML pede ${M.reais(p.caixa.precoFinal)} no lugar de ${M.reais(o.r.ativa.precoFinal)} pra você ganhar da concorrência.` });
      }
    }
    for (const { recusada: p } of todos) {
      if (!p || !p.caixa.el || lista.has(p.caixa.el)) continue;
      lista.set(p.caixa.el, { tipo: "nota", texto: difPorVenda(p.perda) + (p.conta ? " · abaixo de 10%" : ""), dica: "Comparado com a promoção ativa deste anúncio." });
    }
    return lista;
  }
  const comeca = (x) => (x.comeca ? ` · só começa em ${x.comeca}` : "");
  const difPorVenda = (perda) => `${perda > 0 ? "−" : "+"}${M.reais(Math.abs(perda))} por venda`;

  function soltarCaixa(caixa) {
    caixa.removeAttribute("data-zxp-op");
    const t = tags.get(caixa);
    if (t) t.el.remove();
    tags.delete(caixa);
    comDestaque.delete(caixa);
  }

  /**
   * SÓ ESCREVE DEPOIS QUE O ML TERMINA DE MONTAR A PÁGINA (medido em 25/12/2026).
   * Ela chega pronta do servidor e o React do ML assume uns 250 ms depois, bem
   * quando a extensão começava a escrever. Achando um elemento que não era dele,
   * ele jogava a lista fora e montava outra: a tela piscava a cada carregamento.
   * O detalhe do ⓘ só existe depois que ele assume — é o sinal. Sem o sinal (o ML
   * mudou), vale o fim do carregamento, ou 8 s.
   */
  let montada = false;
  const terminouDeMontar = () => (montada = montada || document.readyState === "complete" || document.querySelector(".ps-simulator-detail-content") != null);
  window.addEventListener("load", () => agendar(), { once: true });
  setTimeout(() => { if (!montada) { montada = true; agendar(); } }, 8000);

  // ── A passada: lê tudo, depois escreve só o que mudou ──
  const fretePaginaPorMlb = new Map(); // o envio da página por anúncio, pra janela da promoção, que não traz o detalhe
  function passada() {
    const aqui = naAba();
    for (const el of [card, botao]) el.style.display = aqui ? "" : "none";
    if (!aqui) return;

    const lida = lerTela();
    telaParcial = escondePromocoes();
    if (!conferiDados && !telaParcial && lida.linhas.length) { conferiDados = true; naoBate = !bate(lida.linhas, dadosDe(document)); }
    if (!telaParcial && lida.linhas.length) guardarTela(lida, paginaNaTela());
    const todos = anunciosDaLoja(lida.linhas);
    procurar(todos);
    if (!terminouDeMontar()) { desenharCard(); agendarConferencia(); return; }

    // Anúncio com o que consertar: faixa na linha.
    const comFaixa = new Set();
    for (const o of achados) if (temFaixa(o) && o.linha && o.linha.isConnected) { comFaixa.add(o.linha); porFaixa(o); }
    for (const [linha, f] of [...faixas]) {
      if (comFaixa.has(linha)) continue;
      f.el.remove();
      linha.removeAttribute("data-zxp-aviso");
      faixas.delete(linha);
    }

    // Destaque e etiqueta das caixas (atributo: o ML reescreve a classe da caixa ao clicar).
    const etiqueta = etiquetas(todos);
    for (const caixa of [...comDestaque]) if (!etiqueta.has(caixa) || !caixa.isConnected) soltarCaixa(caixa);
    for (const [caixa, e] of etiqueta) {
      comDestaque.add(caixa);
      if (e.tipo === "nota") caixa.removeAttribute("data-zxp-op");
      else if (caixa.getAttribute("data-zxp-op") !== e.tipo) caixa.setAttribute("data-zxp-op", e.tipo);
      let t = tags.get(caixa);
      if (!t) { t = { el: document.createElement("div"), chave: "" }; tags.set(caixa, t); }
      const chave = `${e.tipo}|${e.texto}|${e.dica}`;
      if (t.chave !== chave) {
        t.el.className = `zxp-op-tag zxp-op-${e.tipo}`;
        t.el.textContent = e.texto;
        t.el.title = e.dica;
        t.chave = chave;
      }
    }

    // Margem de cada promoção.
    const comCustos = temItens(dados);
    for (const c of lida.linhas.flatMap((a) => a.caixas)) {
      if (c.mlb && c.fretePagina != null) fretePaginaPorMlb.set(c.mlb, c.fretePagina);
      if (!c.col4) continue;
      let m = marcas.get(c.el);
      if (comCustos && c.precoFinal != null && c.recebeML != null) {
        const assinatura = `${versaoDados}|${c.mlb}|${c.precoFinal}|${c.recebeML}|${c.fretePagina}`;
        if (!m) { m = { el: novaMarca(), assinatura: "" }; marcas.set(c.el, m); }
        if (m.assinatura !== assinatura) { desenharMarca(m.el, c); m.assinatura = assinatura; }
      }
      // Sem números agora (o ML está recarregando a caixa): a marca anterior fica.
      noFim(c.col4, [m && m.el, tags.get(c.el)?.el]);
    }

    // Navegação: segue o ANÚNCIO, não a posição — entrou na promoção, ele sai da lista e os outros sobem.
    if (indo) {
      const i = achados.findIndex((o) => o.chave === indo.chave);
      indo.saiu = i < 0;
      if (i >= 0) indo.i = i;
      const foco = i >= 0 ? focoDe(achados[i]) : null; // pode ter sido trocado pelo ML
      if (!foco) tirarAtual();
      else if (!foco.hasAttribute("data-zxp-atual")) { tirarAtual(); foco.setAttribute("data-zxp-atual", ""); }
    }
    desenharCard();
    atualizarNav();
    retomarIda();
    avisarNovidade();
    agendarConferencia();
    marcarModal();
  }

  let quadro = 0;
  let quebrou = false; // a última passada deu erro: o que está desenhado é de antes, e o topo avisa
  function agendar() {
    if (quadro) return;
    quadro = requestAnimationFrame(() => {
      quadro = 0;
      const antes = quebrou;
      try {
        passada();
        quebrou = false;
      } catch (e) {
        quebrou = true;
        console.error("ZXP, aba de promoções:", e);
      }
      if (quebrou || antes) desenharCard();
    });
  }

  // ── Botão flutuante: estado e "atualizar custos" ──
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "zxp-botao";
  botao.addEventListener("click", () => {
    if (extensaoTrocada()) { location.reload(); return; }
    botao.textContent = "Atualizando custos…";
    carregar(true);
    conferirPaginas({ forcar: true });
  });
  const vigiaDaTroca = setInterval(() => { if (extensaoTrocada()) { clearInterval(vigiaDaTroca); atualizarBotao(); } }, 5000);
  document.documentElement.appendChild(botao);
  /**
   * O CARD DO TOPO — sempre visível (pedido do dono, 23/11/2026: "não aparece
   * nada lá em cima"). Vermelho com anúncio sem promoção, verde com margem
   * maior, azul só com competitividade, sem cor quando não há nada. O rodapé diz o que foi
   * conferido e quando — é o que diferencia "está tudo certo" de "não vi".
   */
  const VERSAO = (() => { try { return chrome.runtime.getManifest().version; } catch { return ""; } })();
  const card = document.createElement("div");
  card.className = "zxp-card";
  document.documentElement.appendChild(card);
  let cardMinimizado = false;
  card.addEventListener("click", (e) => {
    const acao = e.target?.dataset?.acao;
    if (acao === "ir") irPara(0);
    else if (acao === "lista") mostrarPopup();
    else if (acao === "reler") conferirPaginas({ forcar: true });
    else if (acao === "recarregar") location.reload();
    else if (acao === "min") { cardMinimizado = true; desenharCard(); }
    else if (cardMinimizado) { cardMinimizado = false; desenharCard(); }
  });
  const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  /** O que falta pra poder dizer que a loja está conferida, ou null se não falta nada. */
  function pendencia() {
    if (quebrou) return { texto: "Deu erro ao ler esta tela: confira na mão.", acao: "recarregar", botao: "Recarregar" };
    const n = paginaNaTela();
    if (telaParcial) return { texto: 'O filtro "Ver status" está escondendo promoções: marque as três opções pra eu conferir esta página.' };
    const nomes = (l) => l.slice(0, 3).map((t) => nomeCurto(t.a)).join(", ") + (l.length > 3 ? ` e mais ${l.length - 3}` : "");
    if (conferindo) return { texto: lendoDeNovo ? "Lendo de novo pra ter certeza…" : temTodos() ? "Conferindo de novo…" : `Lendo as outras páginas…${totalDaLoja ? ` ${lidos()} de ${totalDaLoja} anúncios` : ""}` };
    if (erroPaginas) return { texto: `Não consegui ler a página ${erroPaginas.n} da lista: ${erroPaginas.texto}.`, acao: "reler", botao: "Tentar de novo" };
    if (!lidos()) return { texto: "Lendo a tela…" };
    if (paginasQueFaltam().length || faltouAnuncio()) return { texto: temTodos() ? "A lista mudou no ML; já leio de novo." : `Li ${lidos()} de ${totalDaLoja} anúncios; já leio o resto.` };
    if (faltaConfirmar()) return { texto: "Achei um aviso e já leio de novo pra ter certeza." };
    if (aConfirmar.length) return { texto: `O ML respondeu diferente a cada leitura em ${nomes(aConfirmar)}: confira na mão.`, acao: "reler", botao: "Ler de novo" };
    const estranhos = naoLidos.filter((t) => !t.a.carregando);
    if (estranhos.length) return { texto: `Não entendi a tela em ${nomes(estranhos)}: confira na mão.` };
    if (naoBate) return { texto: "As promoções ativas que reconheci nesta página não batem com as do ML: confira na mão." };
    if (naoLidos.length) return { texto: `O ML ainda está carregando ${plural(naoLidos.length, "anúncio", "anúncios")}…` };
    if (n != null && paginas.get(n)?.mudou) return { texto: "O ML mudou esta página depois que você abriu.", acao: "recarregar", botao: "Recarregar" };
    if (!lojaCompleta()) return { texto: totalDaLoja ? `Li ${lidos()} dos ${totalDaLoja} anúncios.` : `Li ${lidos()} anúncios; o ML não disse quantos são.`, acao: "reler", botao: "Ler de novo" };
    if (!temItens(dados)) return { texto: dados && dados.erro ? `Sem os custos do Dash (${dados.erro}): só conferi quem está sem promoção.` : "Buscando os custos no Dash pra conferir as margens…" };
    return null;
  }

  let htmlCard = "";
  function desenharCard() {
    const de = (tipo) => achados.filter((o) => o.tipo === tipo);
    const [sem, abaixo, margem, comp] = [de("semPromo"), de("abaixo"), de("margem"), de("comp")];
    const falta = pendencia();
    const cor = sem.length || abaixo.length ? "alerta" : margem.length ? "verde" : comp.length ? "azul" : "";
    const classe = `zxp-card${cor ? ` zxp-card-${cor}` : ""}`;
    if (card.className !== classe) card.className = classe;
    let html;
    if (cardMinimizado) {
      const resumo = [
        sem.length ? `⚠ ${sem.length} sem promoção` : "",
        abaixo.length ? `▼ ${abaixo.length} abaixo de 10%` : "",
        margem.length ? `▲ ${margem.length} com margem maior` : "",
        comp.length ? `◆ ${plural(comp.length, "proposta", "propostas")} com 10%` : "",
      ].filter(Boolean).join(" · ") || (!falta ? `✓ ${plural(lidos(), "anúncio", "anúncios")}` : conferindo ? "Conferindo…" : "Falta conferir");
      html = `<div class="zxp-mini"><img src="${LOGO}" alt="VAZXPRESS">${resumo}</div>`;
      card.title = "Clique pra abrir";
      card.style.cursor = "pointer";
    } else {
      card.style.cursor = "default";
      card.title = "";
      const bloco = (titulo, linhas, cor = "") => `<div class="zxp-bloco"><div class="zxp-tit${cor && ` zxp-tit-${cor}`}">${titulo}</div>${linhas.map((l) => `<div class="zxp-sub">${l}</div>`).join("")}</div>`;
      const onde = (o) => (o.linha || o.pagina == null ? "" : ` (página ${o.pagina})`);
      const blocos = [];
      if (sem.length) {
        blocos.push(bloco(`⚠ ${plural(sem.length, "anúncio", "anúncios")} SEM PROMOÇÃO ATIVA`, sem.slice(0, 3)
          .map((o) => `<b>${esc(nomeCurto(o.a))}</b>${onde(o)}: ${esc(dizer(o).acao)}`)
          .concat(sem.length > 3 ? [`e mais ${sem.length - 3}`] : []), "alerta"));
      }
      if (abaixo.length) {
        blocos.push(bloco(`▼ ${plural(abaixo.length, "promoção ativa deixa", "promoções ativas deixam")} MENOS DE 10%`, abaixo.slice(0, 3)
          .map((o) => `<b>${esc(nomeCurto(o.a))}</b>${onde(o)}: ${o.r.abaixo.conta.lucro < 0 ? "prejuízo" : `deixa ${M.pct(o.r.abaixo.conta.margem)}`}. ${esc(dizer(o).acao)}`)
          .concat(abaixo.length > 3 ? [`e mais ${abaixo.length - 3}`] : []), "alerta"));
      }
      if (margem.length) {
        const soma = margem.reduce((s, o) => s + o.ganho, 0);
        blocos.push(bloco(`▲ ${plural(margem.length, "anúncio", "anúncios")} com promoção que paga mais`, [`+${M.reais(soma)} por venda somando todos · preço parecido, lucro maior`], "verde"));
      }
      if (comp.length) {
        blocos.push(bloco(`◆ ${plural(comp.length, "proposta", "propostas")} de competitividade que ainda ${comp.length === 1 ? "deixa" : "deixam"} 10%`, comp.slice(0, 3)
          .map((o) => `<b>${esc(nomeCurto(o.a))}</b>${onde(o)}: ${difPorVenda(o.r.proposta.perda)}, sobra ${M.pct(o.r.proposta.conta.margem)}`)
          .concat(comp.length > 3 ? [`e mais ${comp.length - 3}`] : []), "azul"));
      }
      if (!blocos.length) {
        const ativos = lidos() - pausados - naoLidos.length - aConfirmar.length;
        blocos.push(!lidos() ? bloco("Conferindo as promoções…", [])
          : falta ? bloco(`Nada pra avisar em ${plural(ativos, "anúncio", "anúncios")} até aqui`, [])
            : bloco(`✓ ${ativos === 1 ? "O anúncio está" : `Os ${ativos} anúncios estão`} com promoção ativa`, [`Todas deixam 10% ou mais${semConta ? ` (fora ${plural(semConta, "anúncio", "anúncios")} sem custo no Dash)` : ""}. Nenhuma outra oferta de preço parecido paga mais, e nenhuma proposta de competitividade deixa 10%.`], "verde"));
      }
      const desde = Math.min(...[...paginas.values()].map((g) => g.em));
      const rodape = falta
        ? `<div class="zxp-falta">${esc(falta.texto)}${falta.acao ? ` <button type="button" class="zxp-link" data-acao="${falta.acao}">${falta.botao}</button>` : ""}</div>`
        : `<div>Conferi os ${lidos()} anúncios${paginas.size > 1 ? ` (${paginas.size} páginas)` : ""} às ${hora(desde)}${pausados ? ` (${plural(pausados, "pausado", "pausados")})` : ""} · <button type="button" class="zxp-link" data-acao="reler">conferir de novo</button></div>`;
      html = `<div class="zxp-topo"><div><div class="zxp-marca"><img src="${LOGO}" alt="">VAZXPRESS</div>${blocos.join("")}</div><button type="button" class="zxp-x" data-acao="min" title="Minimizar">–</button></div>
        ${achados.length ? `<div class="zxp-acoes"><button type="button" class="zxp-btn zxp-btn-acao" data-acao="ir">Ir aos anúncios →</button><button type="button" class="zxp-btn zxp-btn-claro" data-acao="lista">Ver lista</button></div>` : ""}
        <div class="zxp-rodape">${rodape}<div>extensão ${VERSAO}</div></div>`;
    }
    // Reescrever igual apagava o botão debaixo do mouse no meio do clique.
    if (html !== htmlCard) { card.innerHTML = html; htmlCard = html; }
  }

  function atualizarBotao() {
    if (extensaoTrocada()) {
      botao.textContent = "Extensão atualizada: clique pra recarregar a página ↻";
      botao.style.color = C.atencao;
      botao.title = "A extensão ganhou uma versão nova. Recarregue a página pra usar.";
      return;
    }
    if (!dados) { botao.textContent = "Carregando custos…"; desenharCard(); return; }
    if (dados.erro) { botao.textContent = dados.erro; botao.style.color = C.erro; desenharCard(); return; }
    const em = hora(dados.em);
    botao.style.color = erroAgora ? C.atencao : C.texto;
    botao.textContent = erroAgora
      ? `Custos de ${em} (não atualizou: ${erroAgora}) ↻`
      : `Margem com custos de ${em} · meta ${M.pct(Number(dados.metaMargem) || 10)} ↻`;
    botao.title = "Clique pra buscar de novo os custos do Dash (depois de mudar custo ou imposto no Estoque) e reler as promoções da loja.";
    desenharCard();
  }

  const estilo = document.createElement("style");
  estilo.textContent = `
    @keyframes zxpPisca { 0%,100% { box-shadow: 0 0 0 3px rgba(var(--zxp-rgb),.95), 0 0 14px rgba(var(--zxp-rgb),.55); background-color: rgba(var(--zxp-rgb),.12); }
                          50%     { box-shadow: 0 0 0 3px rgba(var(--zxp-rgb),.25), 0 0 0 rgba(var(--zxp-rgb),0);   background-color: rgba(var(--zxp-rgb),.02); } }
    [data-zxp-op] { --zxp-rgb: ${rgb(C.sucesso)}; animation: zxpPisca 1.1s ease-in-out infinite; border-radius: 8px; }
    [data-zxp-op="comp"] { --zxp-rgb: ${rgb(C.azul)}; }
    [data-zxp-atual] { outline: 3px dashed ${C.azul}; outline-offset: 4px; }
    [data-zxp-aviso] { box-shadow: inset 5px 0 0 ${C.erro}; }
    .zxp-op-tag { margin-top:6px;padding:3px 9px;border-radius:8px;font:700 12px/1.4 ${FONTE};display:inline-block;${chip(C.sucesso)}border-color:${C.sucesso}; }
    .zxp-op-comp { color:${C.ciano};border-color:${C.ciano}; } .zxp-op-nota { color:${C.texto2};border-color:${C.contorno};font-weight:600; }
    .zxp-faixa { order:-1;margin:12px 0 0;padding:11px 14px;border-radius:10px;border:1px solid ${C.erro};background:${C.superficie};color:${C.texto};font:500 13px/1.5 ${FONTE}; }
    .zxp-faixa-tit { font-weight:700;color:${C.erro};letter-spacing:.01em; }
    .zxp-link { border:0;background:transparent;padding:0;color:${C.link};font:inherit;font-weight:700;text-decoration:underline;cursor:pointer; }
    .zxp-marca { display:flex;align-items:center;gap:8px;margin-bottom:8px;font:700 12px ${FONTE};letter-spacing:.06em;color:${C.texto2}; }
    .zxp-marca img { width:22px;height:22px;border-radius:6px;display:block; }
    .zxp-modal-fundo { position:fixed;inset:0;background:rgba(${rgb(C.fundo)},.78);z-index:100000;display:flex;align-items:center;justify-content:center; }
    .zxp-modal { background:${C.superficie};color:${C.texto};border:1px solid ${C.contorno};border-radius:20px;max-width:600px;width:calc(100% - 32px);max-height:80vh;overflow:auto;padding:22px 24px;box-shadow:0 12px 40px rgba(${rgb(C.fundo)},.62);font:14px/1.5 ${FONTE};color-scheme:dark; }
    .zxp-modal h2 { margin:0 0 4px;font-size:18px;font-weight:700;color:${C.texto}; }
    .zxp-modal h3 { margin:16px 0 4px;font-size:15px;font-weight:700; } .zxp-modal h3.alerta { color:${C.erro}; } .zxp-modal h3.verde { color:${C.sucesso}; } .zxp-modal h3.azul { color:${C.ciano}; }
    .zxp-modal ul { padding-left:18px;margin:4px 0 0;list-style:disc; } .zxp-modal li { margin:8px 0; }
    .zxp-btn { border:1px solid transparent;border-radius:10px;padding:9px 14px;font:700 13px ${FONTE};cursor:pointer; }
    .zxp-btn:focus-visible, .zxp-link:focus-visible, .zxp-x:focus-visible { outline:2px solid ${C.ciano};outline-offset:2px; }
    .zxp-btn-acao { background:${DEGRADE};color:${C.sobreAzul}; } .zxp-btn-claro { background:${C.elevada};color:${C.texto};border-color:${C.contorno}; } .zxp-btn:disabled { opacity:.5;cursor:default; }
    .zxp-card { --zxp-cor:${C.contorno};--zxp-luz:${rgb(C.contorno)};position:fixed;top:72px;right:16px;z-index:99999;max-width:400px;background:${C.superficie};color:${C.texto};border:1px solid var(--zxp-cor);border-radius:16px;padding:12px 14px;box-shadow:0 8px 24px rgba(${rgb(C.fundo)},.4);font:500 13px/1.45 ${FONTE}; }
    .zxp-card-alerta { --zxp-cor:${C.erro};--zxp-luz:${rgb(C.erro)}; } .zxp-card-verde { --zxp-cor:${C.sucesso};--zxp-luz:${rgb(C.sucesso)}; } .zxp-card-azul { --zxp-cor:${C.ciano};--zxp-luz:${rgb(C.ciano)}; }
    .zxp-card-alerta, .zxp-card-verde, .zxp-card-azul { border-width:2px;animation:zxpCard 1.1s ease-in-out infinite; }
    @keyframes zxpCard { 0%,100% { box-shadow:0 0 0 5px rgba(var(--zxp-luz),.6),0 8px 24px rgba(${rgb(C.fundo)},.4); } 50% { box-shadow:0 0 0 0 rgba(var(--zxp-luz),0),0 8px 24px rgba(${rgb(C.fundo)},.4); } }
    .zxp-topo { display:flex;justify-content:space-between;gap:10px;align-items:flex-start; }
    .zxp-bloco + .zxp-bloco { margin-top:10px; } .zxp-tit { font-weight:700;font-size:14px; } .zxp-sub { margin-top:2px;color:${C.texto2}; } .zxp-sub b { color:${C.texto}; }
    .zxp-tit-alerta { color:${C.erro}; } .zxp-tit-verde { color:${C.sucesso}; } .zxp-tit-azul { color:${C.ciano}; }
    .zxp-mini { display:flex;align-items:center;gap:8px;font-weight:700; } .zxp-mini img { width:20px;height:20px;border-radius:6px;display:block; }
    .zxp-card-alerta .zxp-mini, .zxp-card-verde .zxp-mini, .zxp-card-azul .zxp-mini { color:var(--zxp-cor); }
    .zxp-acoes { display:flex;gap:8px;margin-top:12px; }
    .zxp-rodape { margin-top:10px;padding-top:8px;border-top:1px solid ${C.linha};font-size:12px;color:${C.texto2}; } .zxp-falta { font-weight:700;color:${C.atencao}; }
    .zxp-x { border:0;background:transparent;color:${C.texto2};font:700 16px system-ui;cursor:pointer;line-height:1;padding:0 2px; }
    .zxp-botao { position:fixed;right:16px;bottom:16px;z-index:99999;padding:9px 14px 9px 38px;border-radius:20px;border:1px solid ${C.contorno};background:${C.superficie} url("${LOGO}") 12px center/18px no-repeat;box-shadow:0 4px 14px rgba(${rgb(C.fundo)},.35);font:600 12px ${FONTE};cursor:pointer;color:${C.texto}; }
    .zxp-nav { position:fixed;left:50%;transform:translateX(-50%);bottom:16px;width:max-content;max-width:calc(100vw - 32px);box-sizing:border-box;z-index:99999;background:${C.superficie};border:2px solid ${C.azul};border-radius:24px;padding:7px 8px 7px 16px;display:flex;gap:8px;align-items:center;box-shadow:0 8px 24px rgba(${rgb(C.fundo)},.45);font:600 13px ${FONTE};color:${C.texto}; }
    .zxp-nav .zxp-btn { white-space:nowrap;flex:none; }
    @media (prefers-reduced-motion: reduce) { [data-zxp-op], .zxp-card { animation:none !important; } [data-zxp-op] { box-shadow:0 0 0 3px rgba(var(--zxp-rgb),.9); } }
  `;
  document.documentElement.appendChild(estilo);

  function mostrarPopup() {
    document.querySelector(".zxp-modal-fundo")?.remove();
    if (!achados.length) return;
    const quem = (o) => `<b>${esc(nomeCurto(o.a))}</b> ${numeroDo(o.a)}${o.linha || o.pagina == null ? "" : ` · página ${o.pagina}`} · <button type="button" class="zxp-link" data-acao="abrir" data-chave="${esc(o.chave)}">ir ao anúncio</button>`;
    const secao = (tipo, cor, titulo, linha) => {
      const lista = achados.filter((o) => o.tipo === tipo);
      return lista.length ? `<h3 class="${cor}">${titulo} (${lista.length})</h3><ul>${lista.map((o) => `<li>${quem(o)}<br>${linha(o)}</li>`).join("")}</ul>` : "";
    };
    const fundo = document.createElement("div");
    fundo.className = "zxp-modal-fundo";
    fundo.innerHTML = `<div class="zxp-modal" role="dialog" aria-label="Promoções pra olhar">
      <div class="zxp-marca"><img src="${LOGO}" alt="">VAZXPRESS</div>
      <h2>Promoções pra olhar</h2>
      ${secao("semPromo", "alerta", "⚠ Sem promoção ativa", (o) => [dizer(o).acao, ...dizer(o).outras].map(esc).join("<br>"))}
      ${secao("abaixo", "alerta", "▼ Promoção ativa deixa menos de 10%", (o) => [dizer(o).resumo, dizer(o).acao, ...dizer(o).outras].map(esc).join("<br>"))}
      ${secao("margem", "verde", "▲ Outra promoção paga mais, com preço parecido", (o) => `${M.reais(o.r.ativa.precoFinal)} → ${M.reais(o.r.margemMaior.caixa.precoFinal)} (${esc(o.r.margemMaior.caixa.titulo)}): +${M.reais(o.ganho)} por venda${comeca(o.r.margemMaior)}`)}
      ${secao("comp", "azul", "◆ Proposta de competitividade que ainda deixa 10%", (o) => `${M.reais(o.r.ativa.precoFinal)} → ${M.reais(o.r.proposta.caixa.precoFinal)}: ${difPorVenda(o.r.proposta.perda)}, sobra ${M.pct(o.r.proposta.conta.margem)}${comeca(o.r.proposta)}`)}
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
        <button type="button" class="zxp-btn zxp-btn-claro" data-acao="fechar">Agora não</button>
        <button type="button" class="zxp-btn zxp-btn-acao" data-acao="ir">Ir aos anúncios →</button>
      </div></div>`;
    fundo.addEventListener("click", (e) => {
      const acao = e.target?.dataset?.acao;
      if (e.target === fundo || acao === "fechar") fundo.remove();
      if (acao === "ir") { fundo.remove(); irPara(0); }
      if (acao === "abrir") {
        fundo.remove();
        const i = achados.findIndex((o) => o.chave === e.target.dataset.chave);
        if (i >= 0) irPara(i);
      }
    });
    document.documentElement.appendChild(fundo);
  }

  /**
   * A lista abre sozinha uma vez por dia pra cada novidade, e só depois de ler
   * a loja inteira e confirmar. Um anúncio sem promoção fica nesse estado até alguém agir:
   * abrir a janela a cada página carregada viraria barulho — o topo já avisa. E
   * nunca por cima de uma janela do ML em uso ("Altere os detalhes da promoção"):
   * espera fechar.
   */
  const janelaDoMlAberta = () => [...document.querySelectorAll('[role="dialog"], .andes-modal')].some((d) => {
    if (d.closest(".zxp-modal-fundo")) return false;
    // Os painéis do ML (notificações, monitor) ficam sempre na página, fora da tela e transparentes: só conta o que se vê.
    const r = d.getBoundingClientRect();
    const c = getComputedStyle(d);
    return r.width > 0 && r.height > 0 && r.left < innerWidth && r.right > 0 && r.top < innerHeight && r.bottom > 0 && c.visibility !== "hidden" && Number(c.opacity) > 0;
  });
  let novidadeVista = false;
  async function avisarNovidade() {
    if (novidadeVista || conferindo || !achados.length || !temItens(dados) || indo) return;
    if ((faltaLer() && !erroPaginas) || janelaDoMlAberta()) return;
    novidadeVista = true;
    const dia = new Date().toLocaleDateString("pt-BR");
    const chaves = achados.map((o) => o.chave);
    try {
      const { promosVistas } = await chrome.storage.local.get("promosVistas");
      const jaVistas = promosVistas && promosVistas.dia === dia ? promosVistas.chaves : [];
      if (chaves.every((c) => jaVistas.includes(c))) return;
      await chrome.storage.local.set({ promosVistas: { dia, chaves: [...new Set([...jaVistas, ...chaves])] } });
    } catch { /* extensão trocada no meio: mostra assim mesmo */ }
    mostrarPopup();
  }

  // Navegação um por um: "2 de 5 · Próxima →" até acabar, inclusive em outra página da lista.
  const nav = document.createElement("div");
  nav.className = "zxp-nav";
  nav.style.display = "none";
  document.documentElement.appendChild(nav);

  /**
   * "instant": a página do ML liga a rolagem animada (scroll-behavior: smooth), e
   * um salto de 8.000 px levava 3 s — ou parava no caminho.
   */
  function rolarAte(el, oferta) {
    el.scrollIntoView({ block: "center", behavior: "instant" });
    if (!oferta || !caixaVisivel(oferta)) return;
    // Sobe o que der pra oferta indicada aparecer junto: a barra de baixo ficava em cima do selo dela.
    const teto = (document.querySelector(".sc-list-grid-header")?.getBoundingClientRect().bottom || 187) + 12;
    const piso = (nav.offsetHeight ? nav.getBoundingClientRect().top : innerHeight) - 12;
    const subir = Math.min(oferta.getBoundingClientRect().bottom - piso, el.getBoundingClientRect().top - teto);
    if (subir > 0) window.scrollBy({ top: subir, behavior: "instant" });
  }

  const caixaVisivel = (box) => box.isConnected && box.getClientRects().length > 0 && box.offsetHeight > 0;
  /**
   * As promoções "oferecidas" ficam numa seção RECOLHIDA da linha ("Conferir
   * mais promoções"): com `display:none` a caixa não tem tamanho e rolar até
   * ela não faz nada — era por isso que o "Ir aos anúncios" parecia morto
   * (30/11/2026). Abre a linha antes de rolar.
   *
   * `pegar` diz qual é a caixa AGORA: ao abrir, o ML joga fora todas as caixas da
   * linha e cria outras (25/12/2026). Esperar pela de antes dava 2 s de espera à
   * toa, e o "Ver a oferta" abria a linha e não mostrava nada.
   * Devolve a caixa que está na tela, ou null se não abriu.
   */
  async function abrirLinha(pegar) {
    for (let t = 0; t < 36; t++) {
      const caixa = pegar();
      if (caixa && caixaVisivel(caixa)) return caixa;
      if (t === 0 && caixa) {
        const linha = caixa.closest(".sc-list-row");
        const raiz = linha && linha.querySelector(".sc-list-collapsible-row");
        const gatilho = linha && linha.querySelector(".sc-list-collapsible-row__trigger");
        // Só abre quando está fechada: clicar numa já aberta fecharia.
        if (gatilho && (!raiz || raiz.className.includes("children-container--close"))) gatilho.click();
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  }

  const tirarAtual = () => document.querySelectorAll("[data-zxp-atual]").forEach((b) => b.removeAttribute("data-zxp-atual"));
  /** Onde parar a tela: na faixa, que diz o que fazer; nos que não têm faixa, na promoção. */
  const focoDe = (o) => (temFaixa(o) ? faixas.get(o.linha)?.el || o.linha : o.caixa || o.linha);
  const IDA = "zxpIda";
  let navToken = 0;
  async function irPara(i) {
    const token = ++navToken;
    tirarAtual();
    if (i >= achados.length) { indo = null; atualizarNav(true); return; }
    let o = achados[i];
    indo = { chave: o.chave, i, saiu: false };
    // Está em outra página da lista (ou fora do filtro): abre a página e continua de lá.
    if (!o.linha) {
      if (o.pagina == null) return;
      sessionStorage.setItem(IDA, JSON.stringify({ chave: o.chave, em: Date.now() }));
      indo = null;
      htmlNav = "";
      nav.textContent = `Abrindo a página ${o.pagina} da lista…`;
      nav.style.display = "flex";
      location.assign(`${location.pathname}?page=${o.pagina}`);
      return;
    }
    atualizarNav();
    /** A caixa de agora: abrindo a linha (e quando quer) o ML troca os elementos da tela por outros. */
    const deAgora = () => { o = achados.find((x) => x.chave === o.chave) || o; return o.caixa; };
    const parar = () => {
      const foco = focoDe(o);
      if (!foco || !foco.isConnected) return;
      if (!foco.hasAttribute("data-zxp-atual")) { tirarAtual(); foco.setAttribute("data-zxp-atual", ""); }
      rolarAte(caixaVisivel(foco) ? foco : o.linha, o.caixa);
    };
    parar(); // na hora: abrir a linha depende do ML
    // De novo logo depois: a lista carrega imagens e abre linhas no caminho, o que empurra a caixa pra fora do centro.
    for (const ms of [0, 350, 450]) {
      await new Promise((r) => setTimeout(r, ms));
      if (token !== navToken) return;
      const abriu = !deAgora() || (await abrirLinha(deAgora));
      if (token !== navToken) return;
      parar();
      if (!abriu) return; // não abre: fica no anúncio, sem puxar a tela de novo
    }
  }

  /** Chegou na página pedida pelo irPara: segue pro anúncio. */
  function retomarIda() {
    let ida;
    try { ida = JSON.parse(sessionStorage.getItem(IDA) || "null"); } catch { ida = null; }
    if (!ida) return;
    const velha = Date.now() - ida.em > 60000;
    const i = achados.findIndex((o) => o.chave === ida.chave && o.linha);
    if (i < 0 && !velha) return; // a página ainda está montando
    sessionStorage.removeItem(IDA);
    if (i >= 0 && !velha) irPara(i);
  }

  let htmlNav = "";
  function atualizarNav(acabou = false) {
    const botaoNav = (acao, cor, rotulo, extra = "") => `<button type="button" class="zxp-btn zxp-btn-${cor}" data-acao="${acao}" ${extra}>${rotulo}</button>`;
    const seguir = (o) => (!o ? "Concluir ✓" : o.linha ? "Próximo →" : `Próximo (página ${o.pagina}) →`);
    let html = "";
    if (acabou) {
      html = `<span>✓ Você viu todos.</span>${botaoNav("sair", "claro", "Fechar")}`;
    } else if (indo && indo.saiu) {
      const restam = achados.length;
      html = `<span>✓ Esse saiu da lista${restam ? ` · ${restam === 1 ? "resta" : "restam"} ${restam}` : ""}</span>${restam ? botaoNav("prox", "acao", seguir(achados[indo.i])) : ""}${botaoNav("sair", "claro", restam ? "✕" : "Fechar", 'title="Parar"')}`;
    } else if (indo) {
      const o = achados[indo.i];
      const oque = o.tipo === "semPromo" ? `<span style="color:${C.erro}">sem promoção</span>`
        : o.tipo === "abaixo" ? `<span style="color:${C.erro}">ativa deixa ${M.pct(o.r.abaixo.conta.margem)}</span>`
        : o.tipo === "margem" ? `<span style="color:${C.sucesso}">+${M.reais(o.ganho)}</span>`
          : `<span style="color:${C.ciano}">competitividade, sobra ${M.pct(o.r.proposta.conta.margem)}</span>`;
      html = `<span>${indo.i + 1} de ${achados.length} · ${oque} · ${esc(nomeCurto(o.a))} ${numeroDo(o.a)}</span>
        ${botaoNav("ant", "claro", "←", indo.i === 0 ? "disabled" : "")}${botaoNav("prox", "acao", seguir(achados[indo.i + 1]))}${botaoNav("sair", "claro", "✕", 'title="Parar"')}`;
    } else if (htmlNav.startsWith("<span>✓ Você viu")) {
      return; // fica até fechar
    }
    if (html === htmlNav) return;
    htmlNav = html;
    nav.innerHTML = html;
    nav.style.display = html ? "flex" : "none";
  }
  nav.addEventListener("click", (e) => {
    const acao = e.target?.dataset?.acao;
    if (acao === "prox" && indo) irPara(indo.saiu ? indo.i : indo.i + 1);
    if (acao === "ant" && indo && indo.i > 0) irPara(indo.i - 1);
    if (acao === "sair") { indo = null; navToken += 1; htmlNav = ""; nav.innerHTML = ""; nav.style.display = "none"; tirarAtual(); }
  });

  // ── Margem dentro da janela "Altere os detalhes da promoção" (pedido do dono, 25/11/2026) ──
  /**
   * A janela não diz o MLB. Ele vem do anúncio em que você clicou ("Alterar",
   * "Participar"…) — guardado no clique — e, sem isso, do título do produto
   * que a janela mostra, procurado na lista.
   */
  let mlbDoUltimoClique = null;
  document.addEventListener("click", (e) => {
    const linha = e.target && e.target.closest && e.target.closest(".sc-list-row");
    if (!linha) return;
    const mlb = M.mlbDaLinha((linha.querySelector(".sc-list-description") || linha).innerText);
    if (mlb) mlbDoUltimoClique = mlb;
  }, true);

  const folhas = (raiz) => [...raiz.querySelectorAll("*")].filter((el) => el.children.length === 0 && !el.closest(".zxp-margem-modal"));
  const meio = (el) => { const r = el.getBoundingClientRect(); return { y: r.top + r.height / 2, x: r.left, h: r.height, w: r.width }; };

  /**
   * Os rótulos ("Você recebe", "Preço final") ficam numa coluna e os valores
   * em outra — o que liga um ao outro é estar na MESMA ALTURA da tela. Ler por
   * posição não depende das classes do ML, que mudam.
   */
  function naMesmaLinha(raiz, rotulo, filtro, soOsMaisAlinhados = false) {
    const r = meio(rotulo);
    let achados = folhas(raiz).concat([...raiz.querySelectorAll("input")])
      .filter((el) => el !== rotulo && filtro(el))
      .map((el) => ({ el, m: meio(el), dy: 0 }))
      .filter(({ m }) => m.w > 0 && m.x > r.x + r.w - 1 && Math.abs(m.y - r.y) <= Math.max(r.h, m.h, 24));
    achados.forEach((x) => { x.dy = Math.abs(x.m.y - r.y); });
    /**
     * Valores de verdade ficam na MESMA linha do rótulo; texto que só está
     * por perto (a frase "Inclui redução de R$ 0,30…", embaixo do "Você
     * recebe") fica uns pixels abaixo. Fica só quem está mais alinhado (até
     * 6 px a mais que o melhor) — sem depender de classes ou de um limite fixo.
     */
    if (soOsMaisAlinhados && achados.length) {
      const melhor = Math.min(...achados.map((x) => x.dy));
      achados = achados.filter((x) => x.dy <= melhor + 6);
    }
    return achados.sort((a, b) => a.m.x - b.m.x).map((x) => x.el);
  }

  function janelaDaPromocao() {
    for (const d of document.querySelectorAll('[role="dialog"], .andes-modal, [class*="modal"]')) {
      if (d.closest(".zxp-modal-fundo")) continue;
      if (d.offsetParent === null && getComputedStyle(d).position !== "fixed") continue;
      if (/Você recebe/i.test(d.innerText) && /Preço final/i.test(d.innerText)) return d;
    }
    return null;
  }

  /**
   * Uma margem POR COLUNA da janela (M.parearColunas): ao alterar, a de
   * "Promoção" (e a do meli+ quando o campo dele está em uso); na
   * contraproposta, a da "Atual" e a da "Nova proposta!", que muda conforme o
   * desconto digitado (dono, 20/12/2026: só a Atual tinha margem).
   */
  function marcarModal() {
    const dlg = janelaDaPromocao();
    if (!dlg) return;
    const fs = folhas(dlg);
    const rotRecebe = fs.find((el) => /^Você recebe$/i.test(el.textContent.trim()));
    const rotPreco = fs.find((el) => /^Preço final$/i.test(el.textContent.trim()));
    if (!rotRecebe || !rotPreco) return;
    const centro = (el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
    // Em uso: campo habilitado com número, ou um valor em reais alinhado ao rótulo.
    const emUso = new Set(naMesmaLinha(dlg, rotPreco, (el) => el.tagName === "INPUT" ? /\d/.test(el.value) && !el.disabled : M.soReais(el.textContent) != null, true));
    if (!emUso.size) return;
    // Vizinhos: também os campos desabilitados, pra o "Você recebe" de uma coluna não ir pra outra.
    const linhaPreco = naMesmaLinha(dlg, rotPreco, (el) => el.tagName === "INPUT").filter((el) => !emUso.has(el)).concat([...emUso]);
    const precos = linhaPreco.map((el) => ({ el, x: centro(el), usavel: emUso.has(el) }));
    // Só o valor puro: a frase "Inclui redução de R$ 0,30…" fica na mesma altura e já foi lida como "Você recebe".
    const recebes = naMesmaLinha(dlg, rotRecebe, (el) => el.tagName !== "INPUT" && M.soReais(el.textContent) != null, true);
    const pares = M.parearColunas(precos, recebes.map((el) => ({ x: centro(el) })))
      .map(({ preco, recebe }) => ({ campoPreco: precos[preco].el, valRecebe: recebes[recebe] }))
      .sort((a, b) => centro(a.valRecebe) - centro(b.valRecebe));
    if (!pares.length) { dlg.querySelectorAll(".zxp-margem-modal").forEach((e) => e.remove()); return; }

    let mlb = mlbDoUltimoClique;
    if (!mlb) {
      const titulo = fs.map((e) => e.textContent.trim()).find((t) => t.length > 20 && !/R\$/.test(t)) || "";
      const linha = [...document.querySelectorAll(".sc-list-row")].find((l) => titulo && (l.querySelector(".sc-list-description") || l).innerText.includes(titulo.slice(0, 30)));
      if (linha) mlb = M.mlbDaLinha((linha.querySelector(".sc-list-description") || linha).innerText);
    }
    const item = mlb && temItens(dados) ? dados.itens[mlb] : null;

    const existentes = [...dlg.querySelectorAll(".zxp-margem-modal")];
    const usadas = [];
    const porPai = new Map();
    pares.forEach(({ campoPreco, valRecebe }, i) => {
      const recebeML = M.soReais(valRecebe.textContent);
      const preco = campoPreco.tagName === "INPUT" ? M.lerReais(`R$ ${campoPreco.value}`) : M.soReais(campoPreco.textContent);
      // Mesma troca do envio que a lista faz (a janela não traz o detalhe do ⓘ: usa o da lista).
      const ajuste = item && item.freteReal != null && recebeML != null ? M.ajusteDeFrete(fretePaginaPorMlb.get(mlb), item.freteReal) : 0;
      const recebe = recebeML != null ? Math.round((recebeML + ajuste) * 100) / 100 : null;
      const el = existentes.find((e) => e.dataset.zxpColuna === String(i) && !usadas.includes(e)) || document.createElement("div");
      el.dataset.zxpColuna = String(i);
      usadas.push(el);
      const assinatura = `${mlb}|${preco}|${recebe}|${versaoDados}|${dados ? (dados.em || dados.erro) : ""}`;
      if (el.zxpAssinatura !== assinatura) {
        el.zxpAssinatura = assinatura;
        desenharMarcaModal(el, { item, preco, recebe, recebeML, ajuste, fretePagina: fretePaginaPorMlb.get(mlb) });
      }
      const pai = valRecebe.parentElement;
      if (!porPai.has(pai)) porPai.set(pai, []);
      porPai.get(pai).push(el);
    });
    existentes.forEach((e) => { if (!usadas.includes(e)) e.remove(); });
    for (const [pai, els] of porPai) noFim(pai, els);
  }

  function desenharMarcaModal(el, { item, preco, recebe, recebeML, ajuste, fretePagina }) {
    el.className = "zxp-margem-modal";
    el.style.cssText = "margin-top:6px;padding:4px 9px;border-radius:8px;font:600 12px/1.4 system-ui,-apple-system,sans-serif;display:inline-block;cursor:help;";
    el.title = "";
    const r = item && preco > 0 && recebe != null ? M.margemDaPromocao({ recebe, precoFinal: preco, custo: item.custo, impostoPct: item.impostoPct }) : null;
    if (!dados || dados.erro) { el.textContent = dados ? `VX · ${dados.erro}` : "VX · carregando custos…"; el.style.cssText += APAGADA; return; }
    if (!item) { el.textContent = "VX · anúncio sem cadastro no Estoque"; el.style.cssText += APAGADA; return; }
    if (!r) { el.textContent = M.custoSuspeito(item.custo) ? `VX · custo ${M.reais(item.custo)} parece errado` : "VX · produto sem custo no Estoque"; el.style.cssText += APAGADA; return; }
    const meta = Number(dados.metaMargem) || 10;
    const st = M.statusDaMargem(r.margem, meta);
    el.textContent = `Margem ${M.pct(r.margem)} · lucro ${M.reais(r.lucro)}${ajuste ? ` · frete real ${M.reais(item.freteReal)}` : ""}`;
    el.style.cssText += chip(COR_DA_MARGEM[st]);
    el.title = [
      item.nome,
      ajuste ? `O ML mostra ${M.reais(recebeML)} descontando ${M.reais(fretePagina)} de envio; nas vendas reais o envio sai ${M.reais(item.freteReal)}.` : "",
      `Você recebe ${M.reais(recebe)} − custo ${M.reais(item.custo)} − imposto ${M.pct(item.impostoPct)} sobre ${M.reais(preco)} (${M.reais(r.imposto)})`,
      `= lucro ${M.reais(r.lucro)} · margem ${M.pct(r.margem)} · meta ${M.pct(meta)}`,
    ].filter(Boolean).join("\n");
  }
  // Digitar no preço/desconto muda o valor do campo sem mexer no DOM: escuta o input também
  // (com folga, pra não mostrar a margem de "R$ 2" no meio de digitar "R$ 25,90").
  let pendenteModal = 0;
  document.addEventListener("input", () => { clearTimeout(pendenteModal); pendenteModal = setTimeout(agendar, 400); }, true);

  /**
   * Mudança que é só nossa (escrever a marca, abrir a conta) não pede outra
   * passada. Marca nossa que SUMIU da página (o ML apagou) pede.
   */
  const ehNosso = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest?.(NOSSO) != null;
  /**
   * Só a lista de promoções e a janela da promoção interessam: mudança no resto
   * da página (cabeçalho, chat, avisos) não refaz nada.
   */
  const AREA = '.sc-list-row, .sc-list-collapsible-row__promotion-box, [role="dialog"], .andes-modal, [class*="modal"]';
  const dentroDaArea = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest?.(AREA) != null;
  const trazArea = (n) => n.nodeType === 1 && (n.matches(AREA) || n.querySelector(AREA) != null);
  function precisaPassada(rec) {
    if (ehNosso(rec.target)) return false;
    const naArea = dentroDaArea(rec.target);
    if (rec.type === "characterData") return naArea; // um número do ML mudou no lugar
    for (const n of rec.addedNodes) if (!ehNosso(n) && (naArea || trazArea(n))) return true;
    for (const n of rec.removedNodes) {
      if (ehNosso(n)) { if (!n.isConnected) return true; continue; }
      if (naArea || trazArea(n)) return true;
    }
    return false;
  }
  new MutationObserver((recs) => {
    if (recs.some(precisaPassada)) agendar();
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  document.addEventListener("visibilitychange", () => { if (!document.hidden) { agendar(); conferirSozinho(); } });
  setInterval(() => { conferirSozinho(VALE_NA_TELA); }, 60000);
  window.addEventListener("pagehide", guardarNaAba);

  lerDaAba();
  try {
    const guardado = await chrome.storage.local.get(["promosAmostras", "promosCertos"]);
    amostras = guardado.promosAmostras || {};
    certos = guardado.promosCertos || {};
  } catch { /* sem guardado: usa só o que a tela mostrar */ }
  atualizarBotao();
  agendar(); // o aviso de "sem promoção" não depende dos custos do Dash
  await carregar(false);
})();
