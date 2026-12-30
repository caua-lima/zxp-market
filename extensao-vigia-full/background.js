import { caminhoDasDatasDaColeta, diaCurto, ESCOLHA_O_ENDERECO, estadoComLimite, lerRespostaDaColeta } from "./leitura.js";
import { proximoHorario } from "./horario.js";
import { C } from "./marca.js";
import { arquivosDoManifesto, decidirRecarga, lerManifesto } from "./recarga.js";
import {
  SITE, caminhoDaLista, caminhoDoDetalhe, enderecoDosEnvios, enxugarDetalhe, enxugarLinha,
  lerDetalhe, lerLista,
} from "./envios.js";

/**
 * Vigia da agenda do Full — o trabalho em segundo plano da extensão.
 *
 * Em horários fixos de 2 em 2 minutos (12:00, 12:02, 12:04…), com o Chrome
 * aberto; com data aberta, todo minuto cheio — é o que faz o celular tocar de novo.: busca no app a lista de envios
 * vigiados (aba Full › "Avise quando abrir data"), abre a página de agendamento
 * de cada um COM O LOGIN DO ML DESTE CHROME (em segundo plano, sem abrir aba) e
 * lê se abriu data (leitura.js). Abriu: notificação e ALARME aqui no PC e aviso
 * ao app, que faz o celular tocar a cada ~1 min até alguém parar. Nada da conta
 * do ML sai deste navegador.
 *
 * Envio com DIA LIMITE (2.11) só toca com vaga até aquele dia; vaga só depois
 * dele fica no estado "datas_depois": aparece na janelinha e no app, sem alarme.
 */

const ALARME = "vigia-agenda-full";
const MINUTOS = 0.5; // a cada 30 s (o mínimo que o Chrome deixa um alarme repetir) — pedido do dono 09/11: vaga dura pouco
/** Com data aberta o alarme do celular toca a cada volta: aí confere de 1 em 1 minuto. */
const MINUTOS_COM_DATA = 0.5;
/**
 * O "ainda sem data" no celular é só pra saber que a vigia está viva: UM por
 * hora, na primeira conferência de cada hora cheia (13:00, 14:00…). Data aberta
 * não espera nada disso: avisa na mesma conferência em que aparece.
 */
const HORA_MS = 60 * 60_000;
const horaDe = (ms) => Math.floor(ms / HORA_MS);
const ML = "https://vendedores.mercadolivre.com.br/shipping/inbounds/";
const SITE_DO_VENDEDOR = "https://vendedores.mercadolivre.com.br";

/**
 * Lê um envio: pergunta ao ML as datas da COLETA A DOMICÍLIO (o mesmo endereço
 * que a página de agendamento usa) e só diz "datas" com horário livre de
 * verdade. Veículo particular, transportadora e fornecedor não contam. Ver
 * leitura.js — inclusive o porquê de a página não ser mais lida.
 */
async function lerEnvio(id) {
  const resp = await fetch(SITE_DO_VENDEDOR + caminhoDasDatasDaColeta(id), {
    credentials: "include", cache: "no-store", headers: { Accept: "application/json" },
  });
  let json = null;
  try { json = await resp.json(); } catch { json = null; }
  // Só os endereços de coleta marcados na janelinha valem (leitura.js conta por quê).
  const { enderecosColeta = [], enderecosConhecidos = {} } = await chrome.storage.local.get(["enderecosColeta", "enderecosConhecidos"]);
  const leitura = lerRespostaDaColeta(resp.status, resp.url, json, enderecosColeta);
  if (leitura.enderecos.length) {
    let mudou = false;
    for (const e of leitura.enderecos) if (enderecosConhecidos[e.id] !== e.rotulo) { enderecosConhecidos[e.id] = e.rotulo; mudou = true; }
    if (mudou) await chrome.storage.local.set({ enderecosConhecidos });
  }
  if (leitura.trecho === ESCOLHA_O_ENDERECO) {
    const { avisouEscolher = false } = await chrome.storage.local.get("avisouEscolher");
    if (!avisouEscolher) {
      notificar("escolher", "Vigia do Full: escolha o endereço da coleta", "Abra a extensão e marque o endereço onde o ML busca. Sem isso o alarme não toca.");
      await chrome.storage.local.set({ avisouEscolher: true });
    }
  }
  return leitura;
}

/** Até quantos envios ao mesmo tempo (o app aceita o mesmo — MAX_VIGIAS). */
const MAX_ENVIOS = 25;
/** Pausa entre um envio e outro na rodada: 20 perguntas de uma vez ao ML seria grosseiro. */
const PAUSA_ENTRE_ENVIOS_MS = 300;
/** Quanto espera pra perguntar de novo antes de tocar (curto: o Chrome encerra a extensão parada há 30 s). */
const CONFERENCIA_MS = 3_000;
/** De quanto em quanto tempo conta ao app que segue tudo igual (o banco tem cota diária). */
const INTERVALO_DO_APP_MS = 10 * 60_000;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function config() {
  const { endereco = "", estados = {} } = await chrome.storage.local.get(["endereco", "estados"]);
  return { endereco, estados };
}

function notificar(id, titulo, corpo) {
  chrome.notifications.create(`vigia-${id}-${Date.now()}`, {
    type: "basic", iconUrl: "icone.png", title: titulo, message: corpo, contextMessage: "VAZXPRESS", priority: 2, requireInteraction: true,
  });
}

/**
 * ALARME DO PC: com data aberta, o PC bipa alto sem parar (documento invisível
 * offscreen.html) até alguém parar — aqui na janelinha, no clique da
 * notificação ou no app ("Parar o alarme", que também cala o celular).
 */
const PAGINA_DO_ALARME = "offscreen.html";

async function alarmeTocando() {
  const docs = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] }).catch(() => []);
  return docs.length > 0;
}

async function tocarAlarmePc() {
  if (await alarmeTocando()) return;
  try {
    await chrome.offscreen.createDocument({
      url: PAGINA_DO_ALARME, reasons: ["AUDIO_PLAYBACK"], justification: "Alarme: abriu data na agenda do Full.",
    });
  } catch { /* já existe (duas voltas ao mesmo tempo) */ }
}

export async function pararAlarmePc() {
  if (await alarmeTocando()) await chrome.offscreen.closeDocument().catch(() => {});
}

/**
 * Foi agendar: abriu a página de agendamento de um envio que está tocando.
 * Para o alarme dele no PC e no celular (o app marca como parado). Os outros
 * envios com data, se houver, continuam tocando.
 */
async function silenciarEnvio(id) {
  const { endereco, estados } = await config();
  if (estados[id] !== "datas") return;
  const { alarmeParado = {} } = await chrome.storage.local.get("alarmeParado");
  alarmeParado[id] = true;
  await chrome.storage.local.set({ alarmeParado });
  const aindaTocando = Object.entries(estados).some(([outro, estado]) => estado === "datas" && !alarmeParado[outro]);
  if (!aindaTocando) await pararAlarmePc();
  if (endereco) {
    await fetch(endereco, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ silenciar: true, inboundId: String(id) }),
    }).catch(() => {});
  }
}

/** Parar daqui também cala o celular (o app marca o alarme como parado). */
async function silenciarTudo() {
  await pararAlarmePc();
  const { endereco, estados } = await config();
  const { alarmeParado = {} } = await chrome.storage.local.get("alarmeParado");
  for (const [id, estado] of Object.entries(estados)) {
    if (estado !== "datas") continue;
    alarmeParado[id] = true;
    if (endereco) {
      await fetch(endereco, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ silenciar: true, inboundId: id }),
      }).catch(() => {});
    }
  }
  await chrome.storage.local.set({ alarmeParado });
}

/**
 * TESTE COMPLETO: faz tudo o que acontece quando abre data — notificação e
 * alarme aqui no PC e o push crítico no celular (pelo app, mesmo caminho) — sem
 * mexer na vigia de verdade. Só a leitura da página do ML fica de fora.
 */
async function simularVaga() {
  const { endereco } = await config();
  if (!endereco) return { ok: false, texto: "Salve o endereço da vigia primeiro." };
  notificar("teste", "TESTE · Abriu data no Full", "Simulação. Se o PC está bipando e o celular tocou, está tudo funcionando. Clique pra parar.");
  await tocarAlarmePc();
  try {
    const r = await fetch(endereco, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ teste: true }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, texto: "O app não aceitou o teste (endereço vencido?). O alarme do PC funcionou." };
    return { ok: true, texto: j.enviados ? `PC bipando. Push mandado pra ${j.enviados} aparelho(s): confira o celular.` : "PC bipando, mas nenhum celular com notificação ligada no app." };
  } catch {
    return { ok: false, texto: "Sem conexão com o app. O alarme do PC funcionou." };
  }
}

const ENDERECO_VENCIDO = "O endereço da vigia não vale mais. No app (aba Full), copie o endereço do cartão, cole aqui e Salvar.";

/**
 * A lista de envios da rodada. Vem da resposta do lote da rodada anterior
 * (guardada); só pergunta ao app à parte na primeira vez ou depois de alguém
 * mudar a lista por aqui (`listaVelha`).
 */
async function listaDaRodada(endereco) {
  const { idsVigiados = null, limites = {}, listaVelha = true } = await chrome.storage.local.get(["idsVigiados", "limites", "listaVelha"]);
  if (Array.isArray(idsVigiados) && !listaVelha) return { ids: idsVigiados, limites };
  const r = await fetch(endereco, { cache: "no-store" });
  if (r.status === 401) return { vencido: true };
  const j = await r.json();
  const ids = (j.ids || []).map(String);
  await chrome.storage.local.set({ idsVigiados: ids, limites: j.limites || {}, listaVelha: false });
  return { ids, limites: j.limites || {} };
}

export async function conferir() {
  const { endereco, estados } = await config();
  if (!endereco) return { ok: false, motivo: "sem_endereco" };

  let ids = [];
  let limites = {};
  try {
    const lista = await listaDaRodada(endereco);
    if (lista.vencido) {
      await chrome.storage.local.set({ ultimo: { em: Date.now(), erro: ENDERECO_VENCIDO } });
      return { ok: false, motivo: "codigo_invalido" };
    }
    ids = lista.ids;
    limites = lista.limites;
  } catch {
    await chrome.storage.local.set({ ultimo: { em: Date.now(), erro: "Sem conexão com o app." } });
    return { ok: false, motivo: "sem_rede" };
  }

  const linhas = [];
  const lote = [];
  for (const [i, id] of ids.slice(0, MAX_ENVIOS).entries()) {
    if (i > 0) await esperar(PAUSA_ENTRE_ENVIOS_MS);
    let leitura = { estado: "indefinido", tipos: [], datas: [], trecho: "" };
    try {
      leitura = await lerEnvio(id);
    } catch { /* rede: indefinido */ }

    const antes = estados[id];
    if (leitura.estado === "login" && antes !== "login") {
      notificar(id, "Vigia do Full: entre no Mercado Livre", "Este Chrome saiu da conta do ML. Entre de novo pra vigia continuar.");
    }
    const datas = leitura.datas || [];
    const estado = estadoComLimite(leitura.estado, datas, limites[id]);
    lote.push({ inboundId: String(id), estado, trecho: String(leitura.trecho || "").slice(0, 300) });
    linhas.push({ id, estado, antes, datas });
  }

  /**
   * CONFERÊNCIA ANTES DE TOCAR (09/11/2026). Na rodada das 8h12, três envios
   * vieram "com horário" ao mesmo tempo e, dois minutos depois, os três sem —
   * com a página do ML dizendo "Não temos datas disponíveis". Data que ACABOU
   * de aparecer só vale se continuar lá numa segunda pergunta, uns segundos
   * depois. Quem já estava tocando não espera de novo.
   */
  const novas = linhas.filter((l) => l.estado === "datas" && l.antes !== "datas");
  if (novas.length) {
    await esperar(CONFERENCIA_MS);
    for (const l of novas) {
      let segunda = { estado: "indefinido", datas: [], trecho: "" };
      try { segunda = await lerEnvio(l.id); } catch { /* rede: não confirma */ }
      const item = lote.find((x) => x.inboundId === String(l.id));
      const visto = item ? item.trecho : "";
      const confirmado = estadoComLimite(segunda.estado, segunda.datas, limites[l.id]);
      if (segunda.estado === "datas") {
        // O app tira os dias do trecho: vale o da segunda leitura.
        l.datas = segunda.datas || [];
        if (item) item.trecho = String(segunda.trecho || "").slice(0, 300);
      }
      if (confirmado === "datas") continue;
      if (confirmado === "datas_depois") {
        // A vaga até o limite sumiu e sobrou só a de depois: não toca.
        l.estado = confirmado;
        if (item) item.estado = confirmado;
        continue;
      }
      // Sumiu na segunda pergunta: não toca. O trecho guarda o que a primeira viu.
      l.estado = segunda.estado === "indefinido" ? "sem_datas" : segunda.estado;
      l.datas = [];
      if (item) { item.estado = l.estado; item.trecho = `horário sumiu na conferência (${CONFERENCIA_MS / 1000} s) · antes: ${visto}`.slice(0, 300); }
      const { descartes = [] } = await chrome.storage.local.get("descartes");
      descartes.unshift({ em: Date.now(), id: String(l.id), visto });
      await chrome.storage.local.set({ descartes: descartes.slice(0, 20) });
    }
  }
  const mudou = linhas.some((l) => l.antes !== l.estado);

  // A rodada inteira numa requisição só (com data, é ela que faz o celular tocar de novo).
  // A resposta traz a lista da próxima rodada e os envios com alarme parado no app.
  let silenciados = [];
  /**
   * O ML é perguntado a cada 30 s, mas o APP só quando algo mudou, quando há
   * data aberta (o celular toca de novo a cada volta) ou a cada 10 min (o
   * "conferido às" e a lista de envios). Mandar toda volta estourou a cota
   * diária do banco em 10/11/2026 e derrubou o Dash inteiro.
   */
  const { ultimoEnvioAoApp = 0 } = await chrome.storage.local.get("ultimoEnvioAoApp");
  const algumaDataAgora = linhas.some((l) => l.estado === "datas");
  const contarAoApp = mudou || algumaDataAgora || Date.now() - ultimoEnvioAoApp >= INTERVALO_DO_APP_MS;
  if (contarAoApp) try {
    await chrome.storage.local.set({ ultimoEnvioAoApp: Date.now() });
    const r = await fetch(endereco, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lote }),
    });
    if (r.status === 401) {
      await chrome.storage.local.set({ ultimo: { em: Date.now(), erro: ENDERECO_VENCIDO } });
      return { ok: false, motivo: "codigo_invalido" };
    }
    const j = await r.json();
    silenciados = (j.silenciados || []).map(String);
    if (Array.isArray(j.ids)) {
      limites = j.limites || {};
      await chrome.storage.local.set({ idsVigiados: j.ids.map(String), limites });
      // O limite pode ter mudado no app desde a última conversa: vale o de agora.
      for (const l of linhas) l.estado = estadoComLimite(l.estado, l.datas, limites[l.id]);
    }
  } catch { /* sem rede: o alarme do PC segue pelo que se leu aqui; a próxima rodada conta ao app */ }

  const algumaData = linhas.some((l) => l.estado === "datas");
  // Abriu AGORA (já conferido duas vezes e com o limite de agora): avisa no PC.
  const abriram = linhas.filter((l) => l.estado === "datas" && l.antes !== "datas");
  for (const l of abriram) {
    const limite = limites[l.id];
    const servem = limite ? l.datas.filter((d) => d <= limite) : l.datas;
    const quando = servem.length ? ` Datas: ${servem.map(diaCurto).join(", ")}.` : "";
    notificar(l.id, `Agenda do Full liberada · envio #${l.id}`, `Tem horário livre pra agendar.${quando} Abra o Mercado Livre e agende já.`);
  }
  for (const l of linhas) { estados[l.id] = l.estado; l.limite = limites[l.id] || ""; delete l.antes; }
  // Envio que saiu da vigia (parado no app) não conta mais pra nada aqui — nem pro alarme.
  const conferidos = new Set(linhas.map((l) => String(l.id)));
  for (const k of Object.keys(estados)) if (!conferidos.has(k)) delete estados[k];

  // Alarme do PC: toca enquanto houver data que ninguém parou (aqui ou no app).
  const { alarmeParado = {} } = await chrome.storage.local.get("alarmeParado");
  // Fechou, ou acabou de abrir: o "parado" de antes não vale pra esta abertura.
  for (const l of linhas) if (l.estado !== "datas" || abriram.includes(l)) delete alarmeParado[l.id];
  for (const id of silenciados) alarmeParado[id] = true;
  await chrome.storage.local.set({ alarmeParado });
  const deveTocar = linhas.some((l) => l.estado === "datas" && !alarmeParado[l.id]);
  if (deveTocar) await tocarAlarmePc(); else await pararAlarmePc();

  // Sinal de vida: tudo conferido e ainda sem data → "ainda sem data" no celular, uma vez por hora.
  const { pulso = true, ultimoPulso = 0 } = await chrome.storage.local.get(["pulso", "ultimoPulso"]);
  const semData = linhas.filter((l) => l.estado === "sem_datas" || l.estado === "datas_depois").map((l) => String(l.id));
  if (pulso && !algumaData && semData.length > 0 && horaDe(Date.now()) !== horaDe(ultimoPulso)) {
    try {
      await fetch(endereco, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pulso: true, ids: semData }),
      });
      await chrome.storage.local.set({ ultimoPulso: Date.now() });
    } catch { /* sem rede: tenta na próxima volta */ }
  }

  chrome.action.setBadgeText({ text: algumaData ? "!" : "" });
  chrome.action.setBadgeBackgroundColor({ color: algumaData ? C.sucesso : C.superficie });
  chrome.action.setBadgeTextColor?.({ color: C.sobreAzul });
  const periodo = algumaData ? MINUTOS_COM_DATA : MINUTOS;
  await agendar(periodo);
  await chrome.storage.local.set({ estados, ultimo: { em: Date.now(), linhas, periodo } });
  return { ok: true, linhas };
}

/**
 * Abriu a página de agendamento de um envio neste Chrome e ele está sem data:
 * passa a vigiar sozinho (não precisa digitar o número no app).
 */
const PAGINA_DO_ENVIO = /^https:\/\/vendedores\.mercadolivre\.com\.br\/shipping\/inbounds\/(\d{5,15})\/appointment/;
const vistosAgora = new Set();

/**
 * Passa a vigiar um envio. Pela aba aberta (automático) ou pelo campo da
 * janelinha (`manual`, que responde o que aconteceu com cada número). Com
 * `limite`, entra também o envio que tem data, mas só depois daquele dia.
 */
async function vigiarEnvio(id, { manual = false, limite = "" } = {}) {
  if (!manual) {
    if (vistosAgora.has(id)) return { ok: false };
    vistosAgora.add(id);
    setTimeout(() => vistosAgora.delete(id), 60_000);
  }
  const { endereco, estados } = await config();
  if (!endereco) return { ok: false, texto: "Salve o endereço da vigia primeiro." };
  try {
    const lista = await fetch(endereco, { cache: "no-store" });
    if (!lista.ok) return { ok: false, texto: "O endereço da vigia não vale mais: copie o do app e Salvar." };
    const ate = limite ? ` Só toca com vaga até ${diaCurto(limite)}.` : "";
    if (((await lista.json()).ids || []).includes(id)) {
      if (!limite) return { ok: true, texto: `#${id}: já está sendo vigiado.` };
      const troca = await fetch(endereco, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ definirLimite: true, inboundId: id, limite }),
      });
      if (!troca.ok) return { ok: false, texto: `#${id}: não consegui mudar o limite. Tente de novo.` };
      await chrome.storage.local.set({ listaVelha: true });
      return { ok: true, texto: `#${id}: já está sendo vigiado.${ate}` };
    }
    const leitura = await lerEnvio(id);
    const estado = estadoComLimite(leitura.estado, leitura.datas, limite);
    if (estado === "datas") {
      const dias = leitura.datas.length ? ` (${leitura.datas.map(diaCurto).join(", ")})` : "";
      return { ok: false, texto: `#${id}: JÁ TEM DATA${dias} na coleta do seu endereço — agende agora no ML.${limite ? "" : " Se precisa de antes, preencha o dia limite."}` };
    }
    if (leitura.estado === "login") return { ok: false, texto: `#${id}: entre no Mercado Livre neste Chrome e tente de novo.` };
    if (leitura.trecho === ESCOLHA_O_ENDERECO) return { ok: false, texto: `#${id}: marque primeiro o endereço da coleta aqui embaixo.` };
    if (estado !== "sem_datas" && estado !== "datas_depois") return { ok: false, texto: `#${id}: não consegui ler esse envio no ML. Confira o número e tente de novo.` };
    const resp = await fetch(endereco, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inboundId: id, estado, trecho: String(leitura.trecho || "").slice(0, 300), novo: true, limite }),
    });
    if (resp.status === 409) {
      if (!manual) notificar(id, `Vigia do Full: limite de ${MAX_ENVIOS} envios`, `Pare um envio no app (aba Full) pra vigiar o #${id}.`);
      return { ok: false, texto: `#${id}: já são ${MAX_ENVIOS} envios vigiados. Pare um no app (aba Full).` };
    }
    if (resp.status === 422) {
      // O envio já tem coleta marcada (até o limite): a vigia dele foi concluída no app.
      const recusa = await resp.json().catch(() => ({}));
      if (recusa && recusa.error === "ja_agendado") {
        return { ok: false, texto: `#${id}: já está agendado${recusa.coleta ? ` pra ${diaCurto(recusa.coleta)}` : ""} — não precisa vigiar.` };
      }
    }
    if (!resp.ok) return { ok: false, texto: `#${id}: o app recusou. Tente de novo.` };
    estados[id] = estado;
    await chrome.storage.local.set({ estados, listaVelha: true });
    if (!manual) notificar(id, `Vigiando o envio #${id}`, "Está sem data. Quando o ML abrir agenda, chega o aviso aqui e no celular.");
    return { ok: true, novo: true, texto: `#${id}: vigiando.${ate}` };
  } catch {
    vistosAgora.delete(id);
    return { ok: false, texto: `#${id}: sem conexão. Tente de novo.` };
  }
}

async function vigiarSeEstiverSemData(id) {
  const r = await vigiarEnvio(id);
  if (r.novo) conferir();
}

/** O campo da janelinha: vários números de uma vez ("80517703, 80517704 80517705"). */
async function vigiarVarios(texto, limite = "") {
  const ids = [...new Set(String(texto || "").match(/\d{5,15}/g) || [])].slice(0, MAX_ENVIOS);
  if (ids.length === 0) return { linhas: ["Digite o número do envio (ex.: 80517703)."] };
  const linhas = [];
  for (const id of ids) linhas.push((await vigiarEnvio(id, { manual: true, limite })).texto);
  await conferir();
  return { linhas };
}

chrome.tabs.onUpdated.addListener(async (_tabId, info, tab) => {
  if (info.status !== "complete") return;
  const m = PAGINA_DO_ENVIO.exec(tab.url || "");
  if (!m) return;
  const { estados } = await config();
  // Foi agendar o envio que está tocando: para o alarme (PC e celular).
  if (estados[m[1]] === "datas") { await silenciarEnvio(m[1]); return; }
  vigiarSeEstiverSemData(m[1]);
});

/**
 * Marca a PRÓXIMA volta no próximo horário redondo (horario.js). É um alarme de
 * uma vez só, remarcado a cada volta: um alarme repetido do Chrome vai
 * escorregando uns segundos e sai do horário redondo.
 */
async function agendar(periodo = MINUTOS) {
  await chrome.alarms.create(ALARME, { when: proximoHorario(periodo) });
}

/**
 * ─── ENVIOS PRO FULL (2.6) ───────────────────────────────────────────────
 *
 * Além da vigia de data, a extensão lê a "Gestão de envios Full" — agenda da
 * coleta, prazo de editar, recebido por produto e custo da coleta — e manda
 * pro app (/api/widget/envios-full, mesmo código da vigia). O app reserva o
 * estoque, desce o anúncio de agência quando o prazo de editar passa e
 * preenche o custo. Ver envios.js e lib/ml/envios-full-sync.ts.
 *
 * Alarme próprio, de 20 em 20 min: o que muda aqui muda em horas, não em
 * segundos — e cada rodada abre algumas páginas do painel.
 */
const ALARME_ENVIOS = "envios-full";
const MINUTOS_ENVIOS = 20;
const VERSAO = chrome.runtime.getManifest().version;

async function lerHtml(caminho) {
  const r = await fetch(SITE + caminho, { credentials: "include", cache: "no-store" });
  if (!r.ok) throw new Error(`ML respondeu ${r.status}`);
  if (/\/login|\/jms\//.test(r.url)) throw new Error("login");
  return r.text();
}

async function postarEnvios(endereco, corpo) {
  const r = await fetch(endereco, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, versao: VERSAO }) });
  if (r.status === 401) throw new Error("endereco_vencido");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.details || `app respondeu ${r.status}`);
  return j;
}

export async function sincronizarEnvios() {
  const { endereco } = await config();
  const destino = enderecoDosEnvios(endereco);
  const registrar = (o) => chrome.storage.local.set({ envios: { em: Date.now(), ...o } });
  if (!destino) { await registrar({ erro: "Salve o endereço da vigia primeiro." }); return { ok: false }; }
  try {
    /**
     * 1) A lista: só a primeira página. Medido em 22/11/2026: a página que o
     * ML entrega por fetch ignora ?page= e ?offset= (sempre os 20 mais
     * recentes — a paginação é feita no navegador). Os 20 mais recentes
     * cobrem todo envio agendado e os finalizados de uns 3 meses, que é o que
     * o app usa.
     */
    const l = lerLista(await lerHtml(caminhoDaLista(1)));
    if (!l) throw new Error("A página de envios do ML mudou de formato.");
    const linhas = l.resultados.map(enxugarLinha);
    const r1 = await postarEnvios(destino, { lista: linhas });
    // 2) O detalhe só de quem o app pediu (agendados, recebendo, recém-finalizados).
    const detalhes = [];
    for (const id of (r1.detalhar || []).slice(0, 15)) {
      try {
        const d = lerDetalhe(await lerHtml(caminhoDoDetalhe(id)));
        if (d) detalhes.push(enxugarDetalhe(d));
      } catch { /* um envio que não abriu não derruba a rodada */ }
    }
    const r2 = detalhes.length ? await postarEnvios(destino, { detalhes }) : r1;
    const texto = `${linhas.length} envios lidos · ${detalhes.length} detalhados`
      + (r2.anuncios && r2.anuncios.length ? ` · anúncio: ${r2.anuncios.join("; ")}` : "")
      + (r2.avisos && r2.avisos.length ? ` · ⚠ ${r2.avisos.join("; ")}` : "");
    await registrar({ ok: true, texto });
    if (r2.anuncios && r2.anuncios.length) {
      notificar("envios", "Envio pro Full travou", `Anúncio de agência ajustado: ${r2.anuncios.join("; ")}`);
    }
    return { ok: true, texto };
  } catch (e) {
    const msg = String(e && e.message || e);
    const erro = msg === "login" ? "Entre no Mercado Livre neste Chrome pra ler os envios."
      : msg === "endereco_vencido" ? ENDERECO_VENCIDO : `Envios: ${msg}`;
    await registrar({ erro });
    return { ok: false, erro };
  }
}

/**
 * Custo e imposto por anúncio, do Dash, pra margem da página de promoções
 * (promocoes.js). Guardado 10 min: a página pede a cada carregamento, e o
 * custo não muda de minuto em minuto. O código da vigia fica aqui no fundo
 * — a página do ML só recebe os números.
 */
async function custosDoDash(forcar) {
  const { endereco, } = await config();
  if (!endereco || !endereco.includes("/api/widget/vigias")) return { erro: "salve o endereço da vigia na extensão" };
  const { custosCache } = await chrome.storage.local.get("custosCache");
  if (!forcar && custosCache && Date.now() - custosCache.em < 10 * 60000) return custosCache;
  try {
    const r = await fetch(endereco.replace("/api/widget/vigias", "/api/widget/custos"), { cache: "no-store" });
    if (r.status === 401) return { erro: "endereço da vigia vencido — gere outro no Dash" };
    if (!r.ok) return { erro: `o Dash respondeu ${r.status}` };
    const j = await r.json();
    await chrome.storage.local.set({ custosCache: j });
    return j;
  } catch {
    return custosCache || { erro: "sem conexão com o Dash" };
  }
}

/**
 * O que o robô sugere em cada campanha, pra tela de campanhas do ML (campanhas-ads.js).
 * Guardado 10 min, como os custos. Só o endereço de um Master recebe.
 */
async function adsDoDash(forcar) {
  const { endereco } = await config();
  if (!endereco || !endereco.includes("/api/widget/vigias")) return { erro: "salve o endereço da vigia na extensão" };
  const { adsCache } = await chrome.storage.local.get("adsCache");
  if (!forcar && adsCache && Date.now() - adsCache.em < 10 * 60000) return adsCache;
  try {
    const r = await fetch(endereco.replace("/api/widget/vigias", "/api/widget/ads") + (forcar ? "&forcar=1" : ""), { cache: "no-store" });
    if (r.status === 401) return { erro: "endereço da vigia vencido, gere outro no Dash" };
    if (r.status === 403) return { erro: "só um Master vê as sugestões" };
    if (!r.ok) return { erro: "não consegui ler o Ads agora, tente de novo em um minuto" };
    const j = await r.json();
    await chrome.storage.local.set({ adsCache: j });
    return j;
  } catch {
    return { erro: "sem conexão com o Dash" };
  }
}

async function agendarEnvios() {
  await chrome.alarms.create(ALARME_ENVIOS, { delayInMinutes: 1, periodInMinutes: MINUTOS_ENVIOS });
}

/**
 * RECARGA SOZINHA quando a pasta da extensão é atualizada (recarga.js). Roda
 * no fim de cada volta da vigia, nunca no meio: recarregar encerra o que
 * estiver em andamento. O que a extensão guarda (endereço, estados, vigias)
 * fica no chrome.storage e atravessa a recarga.
 */
const doDisco = (arquivo) => fetch(chrome.runtime.getURL(arquivo), { cache: "no-store" });

async function recarregarSeMudou() {
  try {
    const manifesto = lerManifesto(await (await doDisco("manifest.json")).text());
    const noDisco = manifesto && manifesto.version;
    if (!noDisco || noDisco === VERSAO) return;
    const { recarga = {} } = await chrome.storage.local.get("recarga");
    // Alarme tocando (offscreen) ou janelinha aberta (popup): espera a próxima volta.
    const emUso = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT", "POPUP"] });
    const decisao = decidirRecarga({ emUso: VERSAO, noDisco, vistaAntes: recarga.vista, tentada: recarga.tentada, ocupada: emUso.length > 0 });
    if (decisao === "nada") return;
    if (decisao === "esperar") { await chrome.storage.local.set({ recarga: { ...recarga, vista: noDisco } }); return; }
    // Versão nova pela metade deixaria a vigia desligada: só vai com todos os arquivos na pasta.
    for (const arquivo of arquivosDoManifesto(manifesto)) if (!(await doDisco(arquivo)).ok) return;
    await chrome.storage.local.set({ recarga: { vista: noDisco, tentada: noDisco, de: VERSAO, em: Date.now() } });
    chrome.runtime.reload();
  } catch { /* disco ilegível agora: tenta na próxima volta */ }
}

chrome.runtime.onInstalled.addListener(() => { agendar(); agendarEnvios(); });
chrome.runtime.onStartup.addListener(() => { agendar(); agendarEnvios(); });
// Rede de segurança: a extensão subiu (inclusive depois de se recarregar) sem a próxima volta marcada.
chrome.alarms.get(ALARME).then((a) => { if (!a) agendar(); });
chrome.alarms.get(ALARME_ENVIOS).then((a) => { if (!a) agendarEnvios(); });
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === ALARME_ENVIOS) { sincronizarEnvios(); return; }
  if (a.name !== ALARME) return;
  await agendar(); // já deixa a próxima marcada (se a volta falhar no meio, a vigia não para)
  await conferir().catch(() => {});
  await recarregarSeMudou();
});
chrome.notifications.onClicked.addListener((nid) => {
  silenciarTudo();
  const id = String(nid).split("-")[1];
  if (/^\d+$/.test(id)) chrome.tabs.create({ url: `${ML}${id}/appointment-v2` });
});
// A janelinha pede "conferir agora".
chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  // Pedido na mão: busca a lista e os limites de agora no app, em vez dos guardados.
  if (msg && msg.tipo === "conferir") { chrome.storage.local.set({ listaVelha: true }).then(conferir).then(responder); return true; }
  if (msg && msg.tipo === "envios") { sincronizarEnvios().then(responder); return true; }
  if (msg && msg.tipo === "custos") { custosDoDash(!!msg.forcar).then(responder); return true; }
  if (msg && msg.tipo === "ads") { adsDoDash(!!msg.forcar).then(responder); return true; }
  if (msg && msg.tipo === "simular") { simularVaga().then(responder); return true; }
  if (msg && msg.tipo === "vigiar") { vigiarVarios(msg.texto, msg.limite || "").then(responder); return true; }
  if (msg && msg.tipo === "parar_alarme") { silenciarTudo().then(() => responder({ ok: true })); return true; }
  if (msg && msg.tipo === "proxima") { chrome.alarms.get(ALARME).then((a) => responder({ em: a ? a.scheduledTime : 0 })); return true; }
  if (msg && msg.tipo === "alarme_tocando") { alarmeTocando().then((t) => responder({ tocando: t })); return true; }
  return false;
});
