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
 * SÓ MOSTRA: nunca clica, digita nem salva nada na página. A decisão vem pronta do Dash
 * (/api/widget/ads), a mesma do robô de lá.
 */
(async () => {
  const S = await import(chrome.runtime.getURL("sugestao-ads.js"));
  const { APAGADA, C, FONTE, chip } = await import(chrome.runtime.getURL("marca.js"));
  const MARCA = "zxp-robo-ads", VELHA = 15 * 60000;
  const COLUNA = { roas: ".campaign-roas_target-cell", verba: ".campaign-budget-cell" };
  const COR = { mexer: C.link, esperar: C.atencao, deixar: C.texto2, conferir: C.atencao };

  let dados = null, lendo = false, ultima = "";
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

  function marcar() {
    const ls = linhas();
    if (!ls.length) { ultima = ""; return; }
    const sugestoes = (dados && dados.campanhas) || {}, situacoes = {};
    for (const l of ls) {
      const d = sugestoes[l.id];
      l.cel = d && d.campo ? l.tr.querySelector(COLUNA[d.campo]) : null;
      situacoes[l.id] = S.situacaoDa(d, valorNaTela(l.cel));
    }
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
      e.title = [d.porque, `Regra: ${d.regra}`, ...(d.avisos || [])].join("\n\n");
      base.append(e);
      if (s === "fazer" && l.cel) {
        const n = novo("span", `${ETIQUETA}margin-left:auto;font-size:14px;font-weight:700;white-space:nowrap;${chip(C.link)}`, `→ ${S.valorNovo(d.campo, d.para)}`);
        n.title = e.title;
        (l.cel.firstElementChild || l.cel).append(n);
      }
    }
  }

  setInterval(marcar, 700);
  // Voltou pra aba com a leitura velha: lê de novo. Aba parada no fundo não gasta nada.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && dados && dados.em && Date.now() - dados.em > VELHA) carregar(false); });
  // A mesma área tem outras telas (relatórios, criar campanha): só lê quando a lista aparece.
  const espera = setInterval(() => { if (linhas().length) { clearInterval(espera); carregar(false); } }, 700);
})();
