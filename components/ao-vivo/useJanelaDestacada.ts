"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { marcarJanelaDestacada } from "@/lib/janela-destacada";
import { marcaNaTela } from "@/lib/marca";

/**
 * A JANELA DESTACADA do Ao vivo — abrir, saber se está na tela, fechar.
 *
 * Usa o Document Picture-in-Picture do Chrome: uma janela pequena, sempre por
 * cima, que o navegador posiciona e a pessoa arrasta pra outro monitor (como o
 * miniplayer do Spotify). Sem ele, oferece — num clique a mais, com aviso — uma
 * janela comum (`window.open`), que pode ficar atrás de outros aplicativos.
 *
 * Quem desenha dentro é a barra (BarraAoVivo), com `createPortal` no `alvo`: o
 * MESMO estado React, nenhuma raiz nova, nenhum Firebase a mais. Por isso este
 * hook mora no nível da barra, fora do modal — fechar o painel não fecha a janela.
 *
 * Regras:
 *  · `requestWindow` sai no gesto do clique, antes de qualquer `await`;
 *  · um clique com a janela já aberta foca a janela, nunca abre outra; clique
 *    duplo enquanto abre é ignorado;
 *  · o X nativo (ou outro PiP que tome o lugar, ou a aba recarregando) só
 *    encerra: limpa os ouvintes e mais nada;
 *  · nunca abre sozinha — só por `destacar()`/`abrirComum()`, chamados num clique.
 */

type ApiPiP = { requestWindow: (o?: { width?: number; height?: number }) => Promise<Window> };

/** "pip" = janela flutuante; "comum" = só a janela comum; "nenhum" = não oferece (celular, iframe). */
export type SuporteDoDestaque = "pip" | "comum" | "nenhum";
export type AvisoDoDestaque = "tela-cheia" | "sem-suporte" | "falhou" | "bloqueada";
export type JanelaAberta = { tipo: "pip" | "comum"; janela: Window; alvo: HTMLElement; visivel: boolean };

export const TAMANHO_INICIAL = { width: 340, height: 230 } as const;

/**
 * O Chrome desconta a faixa de cima dele da altura pedida: no Chrome 159 do
 * Mac, pedir 230 dá 174 de área útil (sempre 56 a menos). Então a primeira
 * abertura pede com essa folga e, aberta a janela, mede a folga de verdade
 * deste navegador pra acertar as próximas. Só em memória: nada gravado.
 */
const FOLGA_DE_PARTIDA = 56;
const FOLGA_MAXIMA = 120;
let folgaMedida: number | null = null;

/** A altura a pedir pra sobrar `TAMANHO_INICIAL.height` de área útil. */
export function alturaAPedir(folga: number | null = folgaMedida): number {
  return TAMANHO_INICIAL.height + (folga ?? FOLGA_DE_PARTIDA);
}

/** Aprende a folga a partir do que o navegador entregou. Valor estranho (zoom, tela pequena) não é aprendido. */
export function aprenderFolga(pedida: number, entregue: number): number | null {
  const folga = pedida - entregue;
  if (Number.isFinite(folga) && folga >= 0 && folga <= FOLGA_MAXIMA) folgaMedida = folga;
  return folgaMedida;
}
const FUNDO = "#020412"; // --vx-fundo: a janela pinta escuro antes do CSS chegar
const NOME_DA_JANELA_COMUM = "zxp-ao-vivo";
/** O título da janela leva a marca da operação; empresa de terceiros fica com o neutro. */
const TITULO = () => `${marcaNaTela() === "vazxpress" ? "VAZXPRESS" : "ZXP"} · Ao vivo`;

function apiPiP(): ApiPiP | null {
  if (typeof window === "undefined") return null;
  const api = (window as unknown as { documentPictureInPicture?: Partial<ApiPiP> }).documentPictureInPicture;
  return api && typeof api.requestWindow === "function" ? (api as ApiPiP) : null;
}

/** Só no cliente, depois da hidratação. Pelo que o navegador TEM, nunca pelo user-agent. */
export function detectarSuporte(): SuporteDoDestaque {
  if (typeof window === "undefined") return "nenhum";
  let noTopo = false;
  try { noTopo = window.top === window.self; } catch { noTopo = false; }
  if (!noTopo) return "nenhum";
  if (window.isSecureContext && apiPiP()) return "pip";
  // Janela comum só faz sentido com mouse (computador); no celular o fluxo de hoje fica.
  const comMouse = typeof window.matchMedia === "function" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  return comMouse ? "comum" : "nenhum";
}

/**
 * Leva pro documento da janela o CSS já carregado nesta aba (inclui os CSS
 * Modules e as fontes do next/font), sem copiar scripts. Os <link> vêm do
 * cache: mesma origem, nada de afrouxar CSP.
 */
function copiarEstilos(de: Document, para: Document): void {
  for (const n of Array.from(de.querySelectorAll('link[rel="stylesheet"], style'))) {
    para.head.appendChild(para.importNode(n, true));
  }
}

function prepararDocumento(w: Window): HTMLElement {
  const doc = w.document;
  const html = doc.documentElement;
  // Fundo escuro já na primeira pintura, antes de o CSS chegar.
  html.lang = "pt-BR";
  html.style.background = FUNDO;
  html.style.colorScheme = "dark";
  // As variáveis das fontes (next/font) moram na classe do <html>.
  html.className = document.documentElement.className;
  doc.title = TITULO();
  // Janela comum reaproveitada pelo nome (a aba recarregou com ela aberta): começa limpa.
  doc.head.replaceChildren();
  doc.body.replaceChildren();
  const charset = doc.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  doc.head.appendChild(charset);
  const titulo = doc.createElement("title");
  titulo.textContent = TITULO();
  doc.head.appendChild(titulo);
  copiarEstilos(document, doc);
  doc.body.style.margin = "0";
  doc.body.style.background = FUNDO;
  doc.body.style.overflow = "hidden";
  const alvo = doc.createElement("div");
  alvo.id = "zxp-ao-vivo-destacado";
  doc.body.appendChild(alvo);
  return alvo;
}

export function useJanelaDestacada(o: { aoPronta?: () => void } = {}) {
  const [suporte, setSuporte] = useState<SuporteDoDestaque>("nenhum");
  const [aberta, setAberta] = useState<JanelaAberta | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [aviso, setAviso] = useState<AvisoDoDestaque | null>(null);

  const atual = useRef<{ janela: Window; desfazer: () => void } | null>(null);
  const abrindoRef = useRef(false);
  const montado = useRef(false);
  const aoProntaRef = useRef(o.aoPronta);
  useEffect(() => { aoProntaRef.current = o.aoPronta; });

  /** Encerra uma vez só (idempotente): ouvintes, timers, marca em memória. */
  const encerrar = useCallback((fecharJanela: boolean) => {
    const a = atual.current;
    if (!a) return;
    atual.current = null;
    a.desfazer();
    marcarJanelaDestacada(false);
    if (fecharJanela) { try { a.janela.close(); } catch { /* já fechada */ } }
    if (montado.current) setAberta(null);
  }, []);

  const preparar = useCallback((w: Window, tipo: JanelaAberta["tipo"]) => {
    const alvo = prepararDocumento(w);
    const doc = w.document;
    const aoSair = () => encerrar(false);
    const aoMudarVisibilidade = () => {
      const visivel = doc.visibilityState === "visible";
      setAberta((a) => (a && a.janela === w && a.visivel !== visivel ? { ...a, visivel } : a));
    };
    w.addEventListener("pagehide", aoSair);
    doc.addEventListener("visibilitychange", aoMudarVisibilidade);
    // Janela comum fechada pelo X nem sempre avisa (pagehide): confere de leve.
    const vigia = tipo === "comum" ? window.setInterval(() => { if (w.closed) encerrar(false); }, 2000) : 0;
    atual.current = {
      janela: w,
      desfazer: () => {
        try { w.removeEventListener("pagehide", aoSair); } catch { /* janela já sem documento */ }
        try { doc.removeEventListener("visibilitychange", aoMudarVisibilidade); } catch { /* idem */ }
        if (vigia) window.clearInterval(vigia);
      },
    };
    marcarJanelaDestacada(true);
    setAberta({ tipo, janela: w, alvo, visivel: doc.visibilityState === "visible" });
    aoProntaRef.current?.();
  }, [encerrar]);

  const focar = useCallback(() => {
    try { atual.current?.janela.focus(); } catch { /* o navegador decide */ }
  }, []);

  /** O clique em "Destacar painel". Tem de ser chamado DENTRO do clique (gesto). */
  const destacar = useCallback(() => {
    if (atual.current) { focar(); return; }
    if (abrindoRef.current) return;
    const api = apiPiP();
    if (!api) { setAviso("sem-suporte"); return; }
    // Em tela cheia o navegador recusa ou tira da tela cheia: a pessoa decide e clica de novo.
    if (document.fullscreenElement) { setAviso("tela-cheia"); return; }
    let pedido: Promise<Window>;
    const altura = alturaAPedir();
    try {
      pedido = api.requestWindow({ width: TAMANHO_INICIAL.width, height: altura });
    } catch {
      setAviso("falhou");
      return;
    }
    abrindoRef.current = true;
    setAbrindo(true);
    setAviso(null);
    pedido.then(
      (w) => {
        abrindoRef.current = false;
        if (!montado.current) { try { w.close(); } catch { /* nada */ } return; }
        setAbrindo(false);
        aprenderFolga(altura, w.innerHeight);
        try { preparar(w, "pip"); } catch { try { w.close(); } catch { /* nada */ } setAviso("falhou"); }
      },
      () => {
        abrindoRef.current = false;
        if (!montado.current) return;
        setAbrindo(false);
        setAviso("falhou");
      },
    );
  }, [focar, preparar]);

  /** "Abrir janela comum" — sempre num clique a mais, depois do aviso. */
  const abrirComum = useCallback(() => {
    if (atual.current) { focar(); return; }
    const w = window.open("", NOME_DA_JANELA_COMUM, `popup,width=${TAMANHO_INICIAL.width + 20},height=${TAMANHO_INICIAL.height + 20}`);
    if (!w) { setAviso("bloqueada"); return; }
    try {
      preparar(w, "comum");
      setAviso(null);
    } catch {
      try { w.close(); } catch { /* nada */ }
      setAviso("falhou");
    }
  }, [focar, preparar]);

  /** A seta "Voltar ao painel" (clique DENTRO da janela): traz o ZXP pra frente, se der, e fecha. */
  const voltar = useCallback(() => {
    try { window.focus(); } catch { /* o navegador decide */ }
    encerrar(true);
  }, [encerrar]);

  const fechar = useCallback(() => encerrar(true), [encerrar]);
  const dispensarAviso = useCallback(() => setAviso(null), []);

  useEffect(() => {
    montado.current = true;
    // Depois da hidratação: o servidor não sabe o que o navegador tem.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura única do ambiente
    setSuporte(detectarSuporte());
    // A aba saindo (recarregar, fechar): a janela comum iria ficar órfã. O PiP fecha sozinho.
    const aoSairDaAba = () => encerrar(true);
    window.addEventListener("pagehide", aoSairDaAba);
    return () => {
      montado.current = false;
      window.removeEventListener("pagehide", aoSairDaAba);
      encerrar(true);
    };
  }, [encerrar]);

  return { suporte, aberta, abrindo, aviso, destacar, abrirComum, voltar, fechar, focar, dispensarAviso };
}

export type ControleDoDestaque = ReturnType<typeof useJanelaDestacada>;
