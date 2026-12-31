/**
 * O QUE O ROBÔ SUGERE, NA TELA DE CAMPANHAS DO ML (content script).
 *
 * Pedido do dono (30/12/2026): o Mercado Livre não deixa o Dash mudar o Ads, então a
 * sugestão vai até a tela onde a pessoa muda. Embaixo do nome da campanha, a ordem do robô;
 * embaixo do ROAS ou do orçamento, o número novo pra digitar no lápis do próprio ML.
 *
 *     Suba o ROAS objetivo de 16,9 para 18,4          16.9x ✎
 *                                                      → 18,4
 *
 * Clicar na etiqueta abre o motivo. E na janela do lápis (ROAS, orçamento ou configurações)
 * o número aparece de novo, com o motivo, porque ali a lista fica escondida atrás.
 *
 * SÓ MOSTRA: nunca clica, digita nem salva nada na página. A decisão vem pronta do Dash
 * (/api/widget/ads), a mesma do robô de lá.
 */
(async () => {
  const S = await import(chrome.runtime.getURL("sugestao-ads.js"));
  const { APAGADA, C, FONTE, chip, rgb } = await import(chrome.runtime.getURL("marca.js"));
  const MARCA = "zxp-robo-ads", VELHA = 15 * 60000;
  const COLUNA = { roas: ".campaign-roas_target-cell", verba: ".campaign-budget-cell" };
  const JANELAS = [[".ml-campaign-roas-modal,.ml-campaign-roas-modal-v2", "roas"], [".ml-campaign-budget-modal", "verba"], [".ml-campaign-settings-modal", null]];
  const COR = { mexer: C.link, esperar: C.atencao, deixar: C.texto2, conferir: C.atencao, feito: C.sucesso };

  let dados = null, lendo = false, ultima = "", agora = {}, naMao = null, aberto = null;
  async function carregar(forcar) {
    if (lendo) return;
    lendo = true; marcar();
    try {
      dados = (await chrome.runtime.sendMessage({ tipo: "ads", forcar })) || { erro: "sem resposta da extensão: recarregue a página" };
    } catch { // a extensão se atualizou com esta página aberta (recarga.js)
      dados = { erro: "a extensão se atualizou: recarregue a página" };
    }
    lendo = false; marcar();
  }

  const novo = (tag, estilo, texto) => { const e = document.createElement(tag); e.className = MARCA; e.style.cssText = estilo; if (texto) e.textContent = texto; return e; };
  const ETIQUETA = `display:block;width:fit-content;max-width:100%;box-sizing:border-box;margin-top:6px;padding:4px 8px;border-radius:8px;font:600 12px/1.35 ${FONTE};white-space:normal;text-align:left;`;

  function linhas() {
    return [...document.querySelectorAll("table tbody tr, table tr.andes-table__row")].flatMap((tr) => {
      const nome = tr.querySelector(".campaign-name-cell"), link = nome && nome.querySelector('a[href*="/campaigns/"]'), id = link && S.idDaCampanha(link.href);
      return id ? [{ tr, nome, id }] : [];
    });
  }
  /** O valor que o ML mostra na coluna, sem contar a nossa etiqueta. */
  function valorNaTela(cel) {
    const v = cel && cel.querySelector('[data-testid$="-value"]');
    return S.lerValor(v ? v.textContent : cel && [...cel.querySelectorAll("span")].filter((e) => !e.closest(`.${MARCA}`)).map((e) => e.textContent).join(" "));
  }

  const linhaDe = (texto, estilo) => { const e = document.createElement("div"); e.style.cssText = estilo; e.textContent = texto; return e; };
  /** O porquê da ordem: os números da campanha, os avisos, o que o histórico mostra e a regra. */
  function motivo(d) {
    const m = document.createElement("div");
    m.style.cssText = `display:flex;flex-direction:column;gap:6px;font:400 13px/1.5 ${FONTE};color:${C.texto};white-space:normal;text-align:left;`;
    m.append(linhaDe(d.porque, ""));
    for (const a of d.avisos || []) m.append(linhaDe(a, `color:${C.atencao}`));
    if (d.historico && d.historico.length) {
      m.append(linhaDe("O que o histórico mostra", `font-weight:700;font-size:12px;color:${C.texto2}`));
      for (const h of d.historico) m.append(linhaDe(h, ""));
    }
    if (d.regra) m.append(linhaDe(`Regra: ${d.regra}`, `font-size:12px;color:${C.texto2}`));
    return m;
  }

  function fecharMotivo() { if (aberto) aberto.el.remove(); aberto = null; }
  /** O motivo num cartão embaixo da etiqueta. Clicar de novo, fora dele ou Esc fecha. */
  function abrirMotivo(id, nome, ancora) {
    const mesma = aberto && aberto.id === id;
    fecharMotivo();
    const d = dados && dados.campanhas && dados.campanhas[id];
    if (mesma || !d) return;
    const r = ancora.getBoundingClientRect(), largura = Math.min(420, innerWidth - 32), el = document.createElement("div");
    el.className = "zxp-robo-motivo"; el.tabIndex = -1;
    el.setAttribute("role", "dialog"); el.setAttribute("aria-label", `Motivo: ${nome}`);
    el.style.cssText = `position:absolute;z-index:1010;box-sizing:border-box;width:${largura}px;left:${scrollX + Math.max(16, Math.min(r.left, innerWidth - largura - 16))}px;top:${scrollY + r.bottom + 6}px;padding:14px 16px;border-radius:12px;background:${C.superficie};border:1px solid ${C.contorno};box-shadow:0 12px 32px rgba(${rgb(C.fundo)},.45);outline:none;`;
    const topo = document.createElement("div"), x = document.createElement("button");
    topo.style.cssText = "display:flex;gap:12px;align-items:flex-start;justify-content:space-between;margin-bottom:8px;";
    const t = document.createElement("div");
    t.append(linhaDe(nome, `font:600 12px/1.4 ${FONTE};color:${C.texto2}`), linhaDe(d.titulo, `font:700 15px/1.4 ${FONTE};color:${COR[d.grupo] || C.texto}`));
    x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Fechar o motivo");
    x.style.cssText = `border:0;background:none;color:${C.texto2};font:400 24px/1 ${FONTE};cursor:pointer;padding:0 4px;`;
    x.addEventListener("click", fecharMotivo);
    topo.append(t, x); el.append(topo, motivo(d)); document.body.append(el);
    aberto = { id, el }; el.focus({ preventScroll: true });
    // Perto do pé da tela: sobe pra cima da etiqueta, se couber.
    const alto = el.offsetHeight;
    if (r.bottom + 6 + alto > innerHeight && r.top - alto - 6 > 0) el.style.top = `${scrollY + r.top - alto - 6}px`;
  }
  const nomeDa = (tr) => { const a = tr.querySelector('.campaign-name-cell a[href*="/campaigns/"]'); return a ? a.textContent.trim() : ""; };
  document.addEventListener("click", (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;
    if (aberto && !alvo.closest(`.zxp-robo-motivo,.${MARCA}`)) fecharMotivo();
    // De qual campanha é a janela que vai abrir: ela mesma não diz.
    const tr = alvo.closest("tr"), link = tr && tr.querySelector('.campaign-name-cell a[href*="/campaigns/"]'), id = link && S.idDaCampanha(link.href);
    if (id) naMao = { id, nome: nomeDa(tr) };
  }, true);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") fecharMotivo(); });

  /** Dentro da janela do lápis: o número a digitar, grande, e o motivo. */
  function janela() {
    const achada = JANELAS.map(([sel, campo]) => ({ el: document.querySelector(sel), campo })).find((j) => j.el);
    const d = achada && naMao && dados && dados.campanhas && dados.campanhas[naMao.id];
    if (!d) return;
    const corpo = achada.el.querySelector(".andes-modal__content"), ja = achada.el.querySelector(".zxp-robo-janela");
    const chave = `${naMao.id}|${agora[naMao.id]}|${dados.em}`;
    if (!corpo || (ja && ja.dataset.chave === chave)) return;
    if (ja) ja.remove();
    fecharMotivo();
    const o = S.naJanela(d, achada.campo, agora[naMao.id]), cor = COR[o.tom] || C.texto2, el = document.createElement("div");
    el.className = "zxp-robo-janela"; el.dataset.chave = chave; el.setAttribute("role", "note");
    el.style.cssText = `box-sizing:border-box;width:100%;margin:0 0 20px;padding:14px 16px;border-radius:12px;background:${C.superficie};border:1px solid ${C.contorno};text-align:left;`;
    el.append(linhaDe(`Robô do Cauã · ${naMao.nome}`, `font:600 12px/1.4 ${FONTE};color:${C.texto2}`));
    if (o.numero) {
      const n = document.createElement("div"), forte = document.createElement("b");
      n.style.cssText = `margin:2px 0 6px;font:600 15px/1.4 ${FONTE};color:${C.texto};`;
      forte.style.cssText = `font-size:26px;color:${cor};`; forte.textContent = o.numero;
      n.append(`${o.verbo} `, forte, ` (hoje está ${o.de})`); el.append(n);
    } else el.append(linhaDe(o.titulo, `margin:2px 0 6px;font:700 15px/1.4 ${FONTE};color:${cor}`));
    if (dados.treino && o.numero) el.append(linhaDe("Em treinamento: fale com o Cauã antes de mudar.", `margin-bottom:6px;font:500 12.5px/1.4 ${FONTE};color:${C.atencao}`));
    el.append(motivo(d));
    corpo.prepend(el);
  }

  function faixa(tabela, situacoes) {
    const f = novo("div", `display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between;margin:0 0 12px;padding:12px 16px;border-radius:12px;background:${C.superficie};border:1px solid ${C.contorno};color:${C.texto};font:500 14px/1.45 ${FONTE};`);
    f.setAttribute("role", "status");
    const texto = document.createElement("div");
    const linha = (t, estilo) => { const d = document.createElement("div"); d.style.cssText = estilo; d.textContent = t; texto.append(d); };
    if (!dados || (lendo && !dados.campanhas)) linha("Robô do Cauã: lendo os últimos dias no Dash…", "font-weight:700");
    else if (dados.erro) linha(`Robô do Cauã: ${dados.erro}`, `font-weight:700;color:${C.atencao}`);
    else {
      linha(`Robô do Cauã: ${dados.resumo}`, "font-weight:700");
      const hora = new Date(dados.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      linha(`${S.ondeFaltam(dados.campanhas, situacoes)} Pelos últimos ${dados.dias} dias, lido às ${hora}.`, `font-size:12.5px;color:${C.texto2}`);
      if (dados.treino) linha("Em treinamento: fale com o Cauã antes de mudar.", `font-size:12.5px;color:${C.atencao}`);
    }
    const b = document.createElement("button");
    b.type = "button"; b.disabled = lendo; b.textContent = lendo ? "Lendo…" : "Atualizar";
    b.style.cssText = `padding:7px 14px;border-radius:8px;border:1px solid ${C.contorno};background:${C.elevada};color:${C.texto};font:600 13px ${FONTE};cursor:pointer;`;
    b.addEventListener("click", () => carregar(true));
    f.append(texto, b);
    // Fora da caixa que rola de lado: a faixa fica parada.
    (tabela.closest(".ml-campaigns-table__table-wrapper") || tabela).insertAdjacentElement("beforebegin", f);
  }

  /** A etiqueta vira botão do motivo, e o clique não chega na tabela do ML. */
  function clicavel(e, l) {
    const abrir = (ev) => { ev.preventDefault(); ev.stopPropagation(); abrirMotivo(l.id, nomeDa(l.tr), e); };
    e.style.cursor = "pointer"; e.tabIndex = 0; e.title = "Clique para ver o motivo"; e.setAttribute("role", "button");
    e.addEventListener("click", abrir);
    e.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") abrir(ev); });
  }

  function marcar() {
    const ls = linhas();
    if (!ls.length) { ultima = ""; return; }
    const sugestoes = (dados && dados.campanhas) || {}, situacoes = {};
    for (const l of ls) {
      const d = sugestoes[l.id];
      l.cel = d && d.campo ? l.tr.querySelector(COLUNA[d.campo]) : null;
      situacoes[l.id] = S.situacaoDa(d, valorNaTela(l.cel));
    }
    agora = situacoes;
    // O ML redesenha a tabela ao trocar de página, de filtro e depois de salvar: refaz só quando algo mudou.
    const inteiras = document.querySelector(`div.${MARCA}`) && ls.every((l) => !sugestoes[l.id] || l.nome.querySelector(`.${MARCA}`));
    const assinatura = JSON.stringify([lendo, dados && (dados.em || dados.erro), ls.map((l) => [l.id, situacoes[l.id]])]);
    if (inteiras && assinatura === ultima) return;
    ultima = assinatura;
    document.querySelectorAll(`.${MARCA}`).forEach((e) => e.remove());
    faixa(ls[0].tr.closest("table"), situacoes);

    for (const l of ls) {
      const d = sugestoes[l.id];
      if (!d) continue;
      const s = situacoes[l.id], base = l.nome.firstElementChild || l.nome;
      const e = s === "feito" ? novo("span", ETIQUETA + chip(C.sucesso), "✓ Feito. Agora espere.")
        : s === "mudou" ? novo("span", ETIQUETA + APAGADA, "O valor mudou depois da leitura. Toque em Atualizar.")
          : novo("span", ETIQUETA + chip(COR[d.grupo] || C.texto2), d.titulo);
      const ver = document.createElement("span");
      ver.textContent = "Ver motivo"; ver.style.cssText = `margin-left:8px;font-weight:500;text-decoration:underline;color:${C.texto2};white-space:nowrap;`;
      e.append(ver); clicavel(e, l);
      base.append(e);
      if (s === "fazer" && l.cel) {
        const n = novo("span", `${ETIQUETA}margin-left:auto;font-size:14px;font-weight:700;white-space:nowrap;${chip(C.link)}`, `→ ${S.valorNovo(d.campo, d.para)}`);
        clicavel(n, l);
        (l.cel.firstElementChild || l.cel).append(n);
      }
    }
  }

  setInterval(marcar, 700);
  setInterval(janela, 250);
  // Voltou pra aba com a leitura velha: lê de novo. Aba parada no fundo não gasta nada.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && dados && dados.em && Date.now() - dados.em > VELHA) carregar(false); });
  // A mesma área tem outras telas (relatórios, criar campanha): só lê quando a lista aparece.
  const espera = setInterval(() => { if (linhas().length) { clearInterval(espera); carregar(false); } }, 700);
})();
