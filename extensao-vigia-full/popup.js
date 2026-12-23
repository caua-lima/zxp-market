import { diaCurto } from "./leitura.js";

const ROTULO = { datas: "DATA LIBERADA — agende já", sem_datas: "sem data", login: "entre no ML neste Chrome", indefinido: "não deu pra ler" };
const $ = (id) => document.getElementById(id);

/** O estado do envio em palavras, com os dias que abriram e o limite. */
function situacao(l) {
  const dias = (l.datas || []).map(diaCurto).join(", ");
  if (l.estado === "datas_depois") return `só ${dias} (você quer até ${diaCurto(l.limite)})`;
  if (l.estado === "datas" && dias) return `${ROTULO.datas} (${dias})`;
  return (ROTULO[l.estado] || l.estado) + (l.limite ? ` até ${diaCurto(l.limite)}` : "");
}

function mostrar(ultimo) {
  const lista = $("lista");
  lista.textContent = "";
  if (!ultimo) { $("quando").textContent = "Ainda não conferiu."; return; }
  if (ultimo.erro) { $("msg").textContent = ultimo.erro; $("msg").className = "erro"; }
  for (const l of ultimo.linhas || []) {
    const li = document.createElement("li");
    const a = document.createElement("span");
    a.textContent = `#${l.id}`;
    const b = document.createElement("span");
    b.textContent = situacao(l);
    b.className = l.estado;
    li.append(a, b);
    lista.append(li);
  }
  if (ultimo.linhas && ultimo.linhas.length === 0) { $("quando").textContent = "Nenhum envio vigiado no app (aba Full)."; return; }
  $("quando").textContent = `conferido às ${relogio(ultimo.em)}`;
  mostrarProxima();
}

const relogio = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

async function mostrarProxima() {
  const r = await chrome.runtime.sendMessage({ tipo: "proxima" }).catch(() => null);
  if (r && r.em) $("quando").textContent = `${$("quando").textContent.split(" · ")[0]} · próxima às ${relogio(r.em)}`;
}

// A janelinha aberta acompanha cada conferência (antes ficava com a hora de quando abriu).
chrome.storage.onChanged.addListener((mudou, area) => {
  if (area === "local" && mudou.ultimo) mostrar(mudou.ultimo.newValue);
  if (area === "local" && mudou.envios) mostrarEnvios(mudou.envios.newValue);
});

/** Última leitura dos envios pro Full (background.js › sincronizarEnvios). */
function mostrarEnvios(e) {
  const el = $("envios");
  if (!e) { el.textContent = "Lê sozinho de 20 em 20 min."; el.className = "mudo"; return; }
  el.textContent = `${relogio(e.em)} · ${e.erro || e.texto || ""}`;
  el.className = e.erro ? "erro" : "mudo";
}

async function iniciar() {
  const { endereco = "", ultimo = null, pulso = true } = await chrome.storage.local.get(["endereco", "ultimo", "pulso"]);
  $("endereco").value = endereco;
  $("pulso").checked = pulso;
  mostrar(ultimo);
  mostrarEnvios((await chrome.storage.local.get("envios")).envios);
}

$("lerEnvios").addEventListener("click", async () => {
  $("envios").textContent = "Lendo os envios no ML…";
  $("envios").className = "mudo";
  const r = await chrome.runtime.sendMessage({ tipo: "envios" }).catch(() => null);
  if (!r) mostrarEnvios((await chrome.storage.local.get("envios")).envios);
});

$("salvar").addEventListener("click", async () => {
  const valor = $("endereco").value.trim();
  let url;
  try { url = new URL(valor); } catch { url = null; }
  if (!url || url.protocol !== "https:" || !url.pathname.endsWith("/api/widget/vigias") || !url.searchParams.get("t")) {
    $("msg").textContent = "Cole o endereço da vigia que o app mostra (aba Full).";
    $("msg").className = "erro";
    return;
  }
  // A extensão só fala com o SEU app: pede permissão pra este endereço e nenhum outro.
  const ok = await chrome.permissions.request({ origins: [`${url.origin}/*`] });
  if (!ok) { $("msg").textContent = "Sem a permissão a extensão não consegue falar com o app."; $("msg").className = "erro"; return; }
  await chrome.storage.local.set({ endereco: url.toString(), estados: {} });
  $("msg").textContent = "Salvo. Conferindo…";
  $("msg").className = "mudo";
  const r = await chrome.runtime.sendMessage({ tipo: "conferir" });
  $("msg").textContent = r && r.ok ? "Vigia ligada." : "Salvo, mas a primeira conferência falhou — veja abaixo.";
  mostrar((await chrome.storage.local.get("ultimo")).ultimo);
});

$("agora").addEventListener("click", async () => {
  $("msg").textContent = "Conferindo…";
  $("msg").className = "mudo";
  await chrome.runtime.sendMessage({ tipo: "conferir" });
  $("msg").textContent = "";
  mostrar((await chrome.storage.local.get("ultimo")).ultimo);
});

$("pulso").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ pulso: e.target.checked, ultimoPulso: 0 });
});

async function mostrarAlarme() {
  const r = await chrome.runtime.sendMessage({ tipo: "alarme_tocando" }).catch(() => null);
  $("pararAlarme").hidden = !(r && r.tocando);
}
$("pararAlarme").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ tipo: "parar_alarme" });
  $("pararAlarme").hidden = true;
  $("msg").textContent = "Alarme parado (aqui e no celular).";
  $("msg").className = "mudo";
});

$("vigiar").addEventListener("click", async () => {
  $("vigiar").disabled = true;
  $("msg").textContent = "Conferindo no ML…";
  $("msg").className = "mudo";
  const r = await chrome.runtime.sendMessage({ tipo: "vigiar", texto: $("numeros").value, limite: $("limite").value }).catch(() => null);
  $("vigiar").disabled = false;
  $("msg").textContent = r && r.linhas ? r.linhas.join("  ·  ") : "Não consegui agora. Tente de novo.";
  if (r && r.linhas && r.linhas.every((l) => /vigiando|já está/.test(l))) $("numeros").value = "";
  mostrar((await chrome.storage.local.get("ultimo")).ultimo);
});

$("simular").addEventListener("click", async () => {
  $("simular").disabled = true;
  $("msg").textContent = "Simulando…";
  $("msg").className = "mudo";
  const r = await chrome.runtime.sendMessage({ tipo: "simular" }).catch(() => null);
  $("simular").disabled = false;
  $("msg").textContent = r ? r.texto : "Não consegui simular agora.";
  $("msg").className = r && r.ok ? "datas" : "erro";
  mostrarAlarme();
});

/** Os endereços de coleta que o ML lista; marcar é o que faz o alarme olhar pra eles. */
async function mostrarEnderecos() {
  const { enderecosConhecidos = {}, enderecosColeta = [] } = await chrome.storage.local.get(["enderecosConhecidos", "enderecosColeta"]);
  const caixa = $("enderecos");
  const ids = Object.keys(enderecosConhecidos);
  if (ids.length === 0) return;
  caixa.textContent = "";
  for (const id of ids) {
    const rotulo = document.createElement("label");
    rotulo.className = "op";
    const marca = document.createElement("input");
    marca.type = "checkbox";
    marca.checked = enderecosColeta.includes(id);
    marca.addEventListener("change", async () => {
      const { enderecosColeta: atuais = [] } = await chrome.storage.local.get("enderecosColeta");
      const novos = marca.checked ? [...new Set([...atuais, id])] : atuais.filter((x) => x !== id);
      await chrome.storage.local.set({ enderecosColeta: novos, avisouEscolher: false });
      $("msg").textContent = novos.length ? "Endereço salvo. Conferindo…" : "Nenhum endereço marcado: o alarme não toca.";
      $("msg").className = novos.length ? "mudo" : "erro";
      await chrome.runtime.sendMessage({ tipo: "conferir" });
    });
    rotulo.append(marca, document.createTextNode(" " + enderecosConhecidos[id]));
    caixa.append(rotulo);
  }
  if (enderecosColeta.length === 0) {
    const aviso = document.createElement("div");
    aviso.className = "erro";
    aviso.textContent = "Marque o endereço onde o ML busca a coleta. Sem isso o alarme não toca.";
    caixa.append(aviso);
  }
}
chrome.storage.onChanged.addListener((mudou, area) => {
  if (area === "local" && (mudou.enderecosConhecidos || mudou.enderecosColeta)) mostrarEnderecos();
});

iniciar();
mostrarAlarme();
mostrarEnderecos();
