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
 * Content script não pode ser módulo: a conta entra por import() dinâmico
 * (por isso margem-promocao.js está em web_accessible_resources).
 */
(async () => {
  const M = await import(chrome.runtime.getURL("margem-promocao.js"));
  const COR = { saudavel: "#00a650", atencao: "#b37400", prejuizo: "#f23d4f" };
  const FUNDO = { saudavel: "#e6f7ed", atencao: "#fff4dc", prejuizo: "#feecee" };
  const NOSSO = ".zxp-margem, .zxp-op-tag, .zxp-margem-modal";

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
    assinaturaOps = "";
    atualizarBotao();
    agendar();
  }

  const colunaDe = (box, n) => [...box.querySelectorAll('[class*="promotion-box__column__"]')]
    .find((c) => [...c.classList].some((k) => k.endsWith(`promotion-box__column__${n}`)));

  /**
   * Preço final da promoção: o PRIMEIRO texto da coluna 3. Ler o innerText da
   * coluna inteira colava o "R$ 57" com o "1 preço de atacado" do lado e dava
   * R$ 571 (Açaí, 23/11/2026).
   */
  const precoDaColuna = (col3) => {
    const el = col3.querySelector('[class*="column__line__text"]') || col3.querySelector('[class*="promotion-box__column__line"]');
    return M.lerReais(el ? el.textContent : col3.innerText);
  };

  // ── Leitura da tela (só lê; nada aqui escreve na página) ──
  function lerTela() {
    const porLinha = new Map(); // linha → { mlb, nome, caixas: [] }
    const caixas = [];
    for (const box of document.querySelectorAll(".sc-list-collapsible-row__promotion-box")) {
      const col1 = colunaDe(box, 1);
      const col3 = colunaDe(box, 3);
      const col4 = colunaDe(box, 4);
      if (!col3 || !col4) continue;
      const linha = box.closest(".sc-list-row");
      let info = linha ? porLinha.get(linha) : null;
      if (linha && !info) {
        const desc = linha.querySelector(".sc-list-description") || linha;
        const texto = desc.innerText;
        info = { mlb: M.mlbDaLinha(texto), nome: (texto.split("\n").find((s) => s.trim()) || "").trim(), caixas: [] };
        porLinha.set(linha, info);
      }
      const valorRecebe = col4.querySelector(".ps-total-charges-with-tooltip__value-container");
      // O detalhe do ⓘ (escondido na página): de onde sai o envio que o ML descontou.
      const detalhe = col4.querySelector(".ps-simulator-detail-content");
      const c = {
        box,
        col4,
        mlb: info ? info.mlb : null,
        precoFinal: precoDaColuna(col3),
        recebe: M.lerReais(valorRecebe ? valorRecebe.textContent : col4.innerText),
        fretePagina: detalhe ? M.freteDoDetalhe(detalhe.textContent) : null,
        recebeML: null,
        ajusteFrete: 0,
        freteReal: null,
        situacao: "outra",
        titulo: "",
      };
      if (col1) {
        const cab = col1.innerText;
        const botoes = [...box.querySelectorAll("button,a")].filter((b) => !b.closest(NOSSO)).map((b) => b.innerText).join(" | ");
        c.situacao = M.situacaoDaPromocao(cab, botoes);
        c.titulo = cab.replace(/\s+/g, " ").replace(/\b(ATIVA|PROGRAMADA)\b/g, "").replace(/Nova proposta!?/i, "").trim();
      }
      caixas.push(c);
      if (info) info.caixas.push(c);
    }
    return { caixas, linhas: [...porLinha.values()] };
  }

  // ── Marca de margem: uma por caixa, reaproveitada ──
  const marcas = new WeakMap(); // caixa → { el, assinatura }
  const abertos = new Set(); // contas abertas com um clique na marca (anúncio + preço)
  const BASE = "margin-top:6px;padding:3px 8px;border-radius:6px;font:600 12px/1.4 system-ui,-apple-system,sans-serif;display:inline-block;";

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

  function desenharMarca(el, c) {
    el.zxp = null;
    el.title = "";
    const item = c.mlb ? dados.itens[c.mlb] : null;
    if (!item) {
      el.textContent = "ZXP: anúncio sem cadastro no Estoque";
      el.style.cssText = BASE + "cursor:help;background:#f0f0f0;color:#666;";
      el.title = `${c.mlb || "MLB?"} não está ligado a nenhum produto do Estoque do Dash.`;
      return;
    }
    const { precoFinal, recebe } = c;
    const r = M.margemDaPromocao({ recebe, precoFinal, custo: item.custo, impostoPct: item.impostoPct });
    if (!r) {
      const estranho = M.custoSuspeito(item.custo);
      el.textContent = estranho ? `ZXP: custo ${M.reais(item.custo)} parece errado` : "ZXP: produto sem custo no Estoque";
      el.style.cssText = BASE + "cursor:help;background:#f0f0f0;color:#666;";
      el.title = `${item.nome}: ${estranho ? "o custo no Estoque do Dash está quase zero — corrija pra ver a margem." : "cadastre o custo no Estoque do Dash pra ver a margem."}`;
      return;
    }
    const meta = Number(dados.metaMargem) || 10;
    const st = M.statusDaMargem(r.margem, meta);
    el.style.cssText = BASE + `background:${FUNDO[st]};color:${COR[st]};cursor:pointer;`;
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

  // ── Oportunidades de margem: outra promoção, preço parecido, lucro maior ──
  let oportunidades = []; // [{ box, nome, ganho, ativa, candidata }]
  let analisados = 0; // anúncios com promoção ativa nesta tela
  let popupJaMostrado = false;
  let navIdx = -1;
  let assinaturaOps = "";
  const tags = new WeakMap(); // caixa → { el, texto }
  const comDestaque = new Set(); // caixas com data-zxp-op

  function procurarOportunidades(linhas) {
    const achadas = [];
    let n = 0;
    for (const info of linhas) {
      const promos = info.caixas.filter((p) => p.precoFinal != null && p.recebe != null);
      const ativa = promos.find((p) => p.situacao === "ativa");
      if (!ativa) continue;
      n += 1;
      const item = info.mlb && temItens(dados) ? dados.itens[info.mlb] : null;
      let melhor = null;
      for (const p of promos) {
        if (p === ativa || p.situacao !== "oferecida") continue;
        const op = M.oportunidadeDeMargem(ativa, p, item ? item.impostoPct : 0);
        if (op && (!melhor || op.ganho > melhor.op.ganho)) melhor = { p, op };
      }
      if (melhor) achadas.push({ box: melhor.p.box, nome: info.nome || info.mlb || "Anúncio", ganho: melhor.op.ganho, difPreco: melhor.op.difPreco, ativa, candidata: melhor.p });
    }
    return { achadas, analisados: n };
  }

  /**
   * Troca o envio da página pelo frete real do anúncio (margem-promocao.js ›
   * ajusteDeFrete), antes de qualquer conta — margem E oportunidades usam o
   * "você recebe" já corrigido. Guarda o envio da página por anúncio pra
   * janela da promoção, que não traz o detalhe.
   */
  const fretePaginaPorMlb = new Map();
  function corrigirFrete(caixas) {
    if (!temItens(dados)) return;
    for (const c of caixas) {
      const item = c.mlb ? dados.itens[c.mlb] : null;
      if (c.mlb && c.fretePagina != null) fretePaginaPorMlb.set(c.mlb, c.fretePagina);
      if (!item || c.recebe == null || item.freteReal == null) continue;
      const ajuste = M.ajusteDeFrete(c.fretePagina, item.freteReal);
      if (!ajuste) continue;
      c.recebeML = c.recebe;
      c.ajusteFrete = ajuste;
      c.freteReal = item.freteReal;
      c.recebe = Math.round((c.recebe + ajuste) * 100) / 100;
    }
  }

  // ── A passada: lê tudo, depois escreve só o que mudou ──
  function passada() {
    const { caixas, linhas } = lerTela();
    corrigirFrete(caixas);
    const { achadas, analisados: n } = procurarOportunidades(linhas);

    // Destaque das oportunidades (atributo: o ML reescreve a classe da caixa).
    const novas = new Map(achadas.map((o) => [o.box, o]));
    for (const box of [...comDestaque]) {
      if (novas.has(box) && box.isConnected) continue;
      box.removeAttribute("data-zxp-op");
      box.removeAttribute("data-zxp-atual");
      const t = tags.get(box);
      if (t) t.el.remove();
      tags.delete(box);
      comDestaque.delete(box);
    }
    for (const o of achadas) {
      if (!o.box.hasAttribute("data-zxp-op")) o.box.setAttribute("data-zxp-op", "");
      comDestaque.add(o.box);
      let t = tags.get(o.box);
      if (!t) { t = { el: document.createElement("div"), texto: "" }; t.el.className = "zxp-op-tag"; tags.set(o.box, t); }
      const texto = `▲ +${M.reais(o.ganho)} por venda vs. a ativa`;
      if (t.texto !== texto) {
        t.el.textContent = texto;
        t.el.title = `Ativa: ${M.reais(o.ativa.precoFinal)}, você recebe ${M.reais(o.ativa.recebe)}.\nEsta: ${M.reais(o.candidata.precoFinal)}, você recebe ${M.reais(o.candidata.recebe)}.\nLucro por venda sobe ${M.reais(o.ganho)} (já descontada a diferença de imposto).`;
        t.texto = texto;
      }
    }

    // Margem de cada promoção.
    const comCustos = temItens(dados);
    for (const c of caixas) {
      let m = marcas.get(c.box);
      if (comCustos && c.precoFinal != null && c.recebe != null) {
        const assinatura = `${versaoDados}|${c.mlb}|${c.precoFinal}|${c.recebe}|${c.fretePagina}`;
        if (!m) { m = { el: novaMarca(), assinatura: "" }; marcas.set(c.box, m); }
        if (m.assinatura !== assinatura) { desenharMarca(m.el, c); m.assinatura = assinatura; }
      }
      // Sem números agora (o ML está recarregando a caixa): a marca anterior fica.
      noFim(c.col4, [m && m.el, tags.get(c.box)?.el]);
    }

    // Navegação: a caixa da vez pode ter sido trocada pelo ML.
    oportunidades = achadas;
    analisados = n;
    if (navIdx >= 0 && oportunidades.length) {
      const atual = oportunidades[Math.min(navIdx, oportunidades.length - 1)].box;
      if (!atual.hasAttribute("data-zxp-atual")) {
        document.querySelectorAll("[data-zxp-atual]").forEach((b) => b.removeAttribute("data-zxp-atual"));
        atual.setAttribute("data-zxp-atual", "");
      }
    }

    // Card, botão e aviso: só quando a lista de oportunidades muda de verdade.
    const assinatura = `${versaoDados}#${n}#` + achadas.map((o) => `${o.nome}|${o.candidata.precoFinal}|${o.candidata.recebe}`).join("¦");
    if (assinatura !== assinaturaOps) {
      assinaturaOps = assinatura;
      atualizarBotao();
      atualizarNav();
      if (achadas.length && !popupJaMostrado) { popupJaMostrado = true; mostrarPopup(); }
    }

    marcarModal();
  }

  let quadro = 0;
  function agendar() {
    if (quadro) return;
    quadro = requestAnimationFrame(() => { quadro = 0; passada(); });
  }

  // ── Botão flutuante: estado e "atualizar custos" ──
  const botao = document.createElement("button");
  botao.type = "button";
  botao.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:99999;padding:8px 12px;border-radius:20px;border:1px solid #ddd;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.15);font:600 12px system-ui,-apple-system,sans-serif;cursor:pointer;color:#333;";
  botao.addEventListener("click", () => {
    if (extensaoTrocada()) { location.reload(); return; }
    botao.textContent = "ZXP · atualizando custos…";
    carregar(true);
  });
  const vigiaDaTroca = setInterval(() => { if (extensaoTrocada()) { clearInterval(vigiaDaTroca); atualizarBotao(); } }, 5000);
  document.documentElement.appendChild(botao);
  /**
   * O CARD DO TOPO — sempre visível (pedido do dono, 23/11/2026: "não aparece
   * nada lá em cima"). Sem oportunidade ele diz que conferiu e não achou, com a
   * versão da extensão: assim dá pra saber que ela está rodando.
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
    else if (acao === "min") { cardMinimizado = true; desenharCard(); }
    else if (cardMinimizado) { cardMinimizado = false; desenharCard(); }
  });
  let htmlCard = "";
  function desenharCard() {
    const n = oportunidades.length;
    card.classList.toggle("zxp-card-verde", n > 0);
    let html;
    if (cardMinimizado) {
      html = n ? `▲ ${n} oportunidade${n === 1 ? "" : "s"}` : "ZXP ✓";
      card.title = "Clique pra abrir";
      card.style.cursor = "pointer";
    } else {
      card.style.cursor = "default";
      card.title = "";
      if (!dados) html = `<b>ZXP</b> · procurando oportunidades de margem…`;
      else if (n > 0) {
        const total = oportunidades.reduce((s, o) => s + o.ganho, 0);
        html = `<div style="display:flex;justify-content:space-between;gap:10px;align-items:start">
          <div><div style="font-size:15px">▲ ${n} oportunidade${n === 1 ? "" : "s"} de melhoria na margem</div>
          <div style="font-weight:500;opacity:.95">+${M.reais(total)} por venda somando todas · preço parecido, lucro maior</div></div>
          <button type="button" class="zxp-x" data-acao="min" title="Minimizar">–</button></div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button type="button" class="zxp-btn zxp-btn-branco" data-acao="ir">Ir aos anúncios →</button>
          <button type="button" class="zxp-btn zxp-btn-contorno" data-acao="lista">Ver lista</button></div>`;
      } else {
        html = `<div style="display:flex;justify-content:space-between;gap:10px;align-items:start">
          <div><div><b>ZXP</b> · nenhuma oportunidade de margem agora</div>
          <div style="font-weight:500;color:#666">Conferi ${analisados} anúncio${analisados === 1 ? "" : "s"} com promoção ativa: nenhuma outra oferta de preço parecido paga mais. Quando aparecer, ela pisca em verde aqui.</div></div>
          <button type="button" class="zxp-x" data-acao="min" title="Minimizar">–</button></div>
        <div style="font-weight:500;color:#999;font-size:11px;margin-top:4px">extensão ${VERSAO}</div>`;
      }
    }
    // Reescrever igual apagava o botão debaixo do mouse no meio do clique.
    if (html !== htmlCard) { card.innerHTML = html; htmlCard = html; }
  }

  function atualizarBotao() {
    if (extensaoTrocada()) {
      botao.textContent = "ZXP · extensão atualizada: clique pra recarregar a página ↻";
      botao.style.color = "#b37400";
      botao.title = "A extensão ganhou uma versão nova. Recarregue a página pra usar.";
      return;
    }
    if (!dados) { botao.textContent = "ZXP · carregando custos…"; desenharCard(); return; }
    if (dados.erro) { botao.textContent = `ZXP · ${dados.erro}`; botao.style.color = "#f23d4f"; desenharCard(); return; }
    const hora = new Date(dados.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    botao.style.color = erroAgora ? "#b37400" : "#333";
    botao.textContent = erroAgora
      ? `ZXP · custos de ${hora} (não atualizou: ${erroAgora}) ↻`
      : `ZXP · margem com custos de ${hora} · meta ${M.pct(Number(dados.metaMargem) || 10)} ↻`;
    botao.title = "Clique pra buscar de novo os custos do Dash (depois de mudar custo ou imposto no Estoque).";
    desenharCard();
  }

  const estilo = document.createElement("style");
  estilo.textContent = `
    @keyframes zxpPisca { 0%,100% { box-shadow: 0 0 0 3px rgba(0,166,80,.95), 0 0 14px rgba(0,166,80,.55); background-color: rgba(0,166,80,.10); }
                          50%     { box-shadow: 0 0 0 3px rgba(0,166,80,.25), 0 0 0 rgba(0,166,80,0);   background-color: rgba(0,166,80,.02); } }
    [data-zxp-op] { animation: zxpPisca 1.1s ease-in-out infinite; border-radius: 8px; }
    [data-zxp-atual] { outline: 3px dashed #00a650; outline-offset: 4px; }
    .zxp-op-tag { margin-top:6px;padding:3px 8px;border-radius:6px;font:700 12px/1.4 system-ui,-apple-system,sans-serif;display:inline-block;background:#00a650;color:#fff; }
    .zxp-modal-fundo { position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:100000;display:flex;align-items:center;justify-content:center; }
    .zxp-modal { background:#fff;color:#333;border-radius:12px;max-width:520px;width:calc(100% - 32px);max-height:80vh;overflow:auto;padding:20px 22px;box-shadow:0 10px 40px rgba(0,0,0,.3);font:14px/1.45 system-ui,-apple-system,sans-serif; }
    .zxp-modal h2 { margin:0 0 6px;font-size:18px;color:#00a650; }
    .zxp-modal li { margin:6px 0; }
    .zxp-btn { border:0;border-radius:8px;padding:9px 14px;font:600 13px system-ui,-apple-system,sans-serif;cursor:pointer; }
    .zxp-btn-verde { background:#00a650;color:#fff; } .zxp-btn-claro { background:#f0f0f0;color:#333; }
    .zxp-card { position:fixed;top:72px;right:16px;z-index:99999;max-width:380px;background:#fff;color:#333;border:1px solid #ddd;border-radius:12px;padding:10px 12px;box-shadow:0 4px 16px rgba(0,0,0,.15);font:600 13px/1.4 system-ui,-apple-system,sans-serif; }
    .zxp-card-verde { background:#00a650;color:#fff;border-color:#00a650;animation:zxpCard 1.1s ease-in-out infinite; }
    @keyframes zxpCard { 0%,100% { box-shadow:0 0 0 4px rgba(0,166,80,.45),0 4px 16px rgba(0,0,0,.2); } 50% { box-shadow:0 0 0 0 rgba(0,166,80,0),0 4px 16px rgba(0,0,0,.2); } }
    .zxp-x { border:0;background:transparent;color:inherit;font:700 16px system-ui;cursor:pointer;line-height:1;padding:0 2px; }
    .zxp-btn-branco { background:#fff;color:#00a650; } .zxp-btn-contorno { background:transparent;color:#fff;border:1px solid #fff; }
    .zxp-nav { position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:99999;background:#fff;border:2px solid #00a650;border-radius:24px;padding:6px 8px 6px 14px;display:flex;gap:8px;align-items:center;box-shadow:0 4px 16px rgba(0,0,0,.2);font:600 13px system-ui,-apple-system,sans-serif;color:#333; }
  `;
  document.documentElement.appendChild(estilo);

  function mostrarPopup() {
    document.querySelector(".zxp-modal-fundo")?.remove();
    if (!oportunidades.length) return;
    const fundo = document.createElement("div");
    fundo.className = "zxp-modal-fundo";
    const total = oportunidades.reduce((s, o) => s + o.ganho, 0);
    fundo.innerHTML = `<div class="zxp-modal" role="dialog" aria-label="Oportunidades de melhoria na margem">
      <h2>▲ Oportunidades de melhoria na margem</h2>
      <div>${oportunidades.length === 1 ? "1 anúncio tem" : `${oportunidades.length} anúncios têm`} outra promoção com <b>preço parecido</b> e <b>lucro maior</b> que a ativa
      (+${M.reais(total)} por venda somando todos).</div>
      <ul style="padding-left:18px;margin:10px 0 14px"></ul>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button type="button" class="zxp-btn zxp-btn-claro" data-acao="fechar">Agora não</button>
        <button type="button" class="zxp-btn zxp-btn-verde" data-acao="ir">Ir aos anúncios →</button>
      </div></div>`;
    const ul = fundo.querySelector("ul");
    for (const o of oportunidades) {
      const li = document.createElement("li");
      li.textContent = `${o.nome}: ${M.reais(o.ativa.precoFinal)} → ${M.reais(o.candidata.precoFinal)} (${o.candidata.titulo}) · +${M.reais(o.ganho)} por venda`;
      ul.appendChild(li);
    }
    fundo.addEventListener("click", (e) => {
      const acao = e.target?.dataset?.acao;
      if (e.target === fundo || acao === "fechar") fundo.remove();
      if (acao === "ir") { fundo.remove(); irPara(0); }
    });
    document.documentElement.appendChild(fundo);
  }

  // Navegação um por um: "Oportunidade 2 de 5 · Próxima →" até acabar.
  const nav = document.createElement("div");
  nav.className = "zxp-nav";
  nav.style.display = "none";
  document.documentElement.appendChild(nav);

  /**
   * As promoções "oferecidas" ficam numa seção RECOLHIDA da linha ("Conferir
   * mais promoções"): com `display:none` a caixa não tem tamanho e rolar até
   * ela não faz nada — era por isso que o "Ir aos anúncios" parecia morto
   * (30/11/2026). Abre a linha antes de rolar.
   */
  const caixaVisivel = (box) => box.isConnected && box.getClientRects().length > 0 && box.offsetHeight > 0;
  async function abrirLinha(box) {
    if (caixaVisivel(box)) return;
    const linha = box.closest(".sc-list-row");
    const raiz = linha && linha.querySelector(".sc-list-collapsible-row");
    const gatilho = linha && linha.querySelector(".sc-list-collapsible-row__trigger");
    // Só abre quando está fechada: clicar numa já aberta fecharia.
    if (gatilho && (!raiz || raiz.className.includes("children-container--close"))) gatilho.click();
    for (let t = 0; t < 15 && !caixaVisivel(box); t++) await new Promise((r) => setTimeout(r, 120));
  }

  const tirarAtual = () => document.querySelectorAll("[data-zxp-atual]").forEach((b) => b.removeAttribute("data-zxp-atual"));
  let navToken = 0;
  async function irPara(i) {
    const token = ++navToken;
    tirarAtual();
    if (i >= oportunidades.length) { navIdx = -1; atualizarNav(true); return; }
    navIdx = i;
    atualizarNav();
    let o = oportunidades[i];
    await abrirLinha(o.box);
    // O ML pode refazer a lista ao abrir a linha: pega a caixa atual desta oportunidade.
    await new Promise((r) => setTimeout(r, 350));
    if (token !== navToken) return;
    o = oportunidades[Math.min(i, oportunidades.length - 1)] || o;
    if (!caixaVisivel(o.box)) await abrirLinha(o.box);
    if (token !== navToken) return;
    tirarAtual();
    o.box.setAttribute("data-zxp-atual", "");
    /**
     * Rolagem direta, e de novo logo depois: a lista carrega imagens e abre
     * linhas no caminho, o que empurra a caixa pra fora do centro. A rolagem
     * "smooth" nem chegava em saltos longos (medido: caixa a 3.000 px da tela).
     */
    o.box.scrollIntoView({ block: "center" });
    await new Promise((r) => setTimeout(r, 450));
    if (token === navToken && o.box.isConnected) o.box.scrollIntoView({ block: "center" });
  }

  function atualizarNav(acabou = false) {
    if (acabou) {
      nav.innerHTML = `<span>✓ Você viu todas as oportunidades.</span><button type="button" class="zxp-btn zxp-btn-claro" data-acao="sair">Fechar</button>`;
      nav.style.display = "flex";
    } else if (navIdx < 0 || !oportunidades.length) {
      nav.style.display = "none";
      return;
    } else {
      const idx = Math.min(navIdx, oportunidades.length - 1);
      const o = oportunidades[idx];
      nav.innerHTML = `<span>Oportunidade ${idx + 1} de ${oportunidades.length} · <span style="color:#00a650">+${M.reais(o.ganho)}</span> · ${o.nome.slice(0, 40)}</span>
        <button type="button" class="zxp-btn zxp-btn-claro" data-acao="ant" ${idx === 0 ? "disabled" : ""}>←</button>
        <button type="button" class="zxp-btn zxp-btn-verde" data-acao="prox">${idx + 1 < oportunidades.length ? "Próxima →" : "Concluir ✓"}</button>
        <button type="button" class="zxp-btn zxp-btn-claro" data-acao="sair" title="Parar">✕</button>`;
      nav.style.display = "flex";
    }
  }
  nav.addEventListener("click", (e) => {
    const acao = e.target?.dataset?.acao;
    if (acao === "prox") irPara(navIdx + 1);
    if (acao === "ant" && navIdx > 0) irPara(navIdx - 1);
    if (acao === "sair") { navIdx = -1; nav.style.display = "none"; tirarAtual(); }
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
    el.style.cssText = "margin-top:6px;padding:4px 9px;border-radius:7px;font:600 12px/1.4 system-ui,-apple-system,sans-serif;display:inline-block;cursor:help;";
    el.title = "";
    const r = item && preco > 0 && recebe != null ? M.margemDaPromocao({ recebe, precoFinal: preco, custo: item.custo, impostoPct: item.impostoPct }) : null;
    if (!dados || dados.erro) { el.textContent = dados ? `ZXP · ${dados.erro}` : "ZXP · carregando custos…"; el.style.cssText += "background:#f0f0f0;color:#666;"; return; }
    if (!item) { el.textContent = "ZXP · anúncio sem cadastro no Estoque"; el.style.cssText += "background:#f0f0f0;color:#666;"; return; }
    if (!r) { el.textContent = M.custoSuspeito(item.custo) ? `ZXP · custo ${M.reais(item.custo)} parece errado` : "ZXP · produto sem custo no Estoque"; el.style.cssText += "background:#f0f0f0;color:#666;"; return; }
    const meta = Number(dados.metaMargem) || 10;
    const st = M.statusDaMargem(r.margem, meta);
    el.textContent = `Margem ${M.pct(r.margem)} · lucro ${M.reais(r.lucro)}${ajuste ? ` · frete real ${M.reais(item.freteReal)}` : ""}`;
    el.style.cssText += `background:${FUNDO[st]};color:${COR[st]};`;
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

  atualizarBotao();
  await carregar(false);
})();
