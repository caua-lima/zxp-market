"use client";

import { useEffect, useRef } from "react";
import { validarDeepLink } from "@/lib/domain/deep-link";
import { registrarCliqueDoAviso } from "@/lib/firebase/push";

/**
 * O toque numa notificação com o app JÁ ABERTO, nas páginas fora do painel
 * (/tarefas, /atendimento).
 *
 * O Service Worker não navega a janela (recarregaria a página): foca e manda
 * `{ tipo: "abrir", deepLink, eventId }`. Só o painel (app/page.tsx) escutava
 * isso — na página da Colaboradora o toque só trazia o app pra frente, sem
 * abrir nada. Aqui a página decide o que fazer com o destino, que chega
 * validado pela mesma regra do Service Worker; o clique é registrado como no
 * painel.
 */
export function useAbrirDoServiceWorker(abrir: (destino: string) => void) {
  const ref = useRef(abrir);
  useEffect(() => { ref.current = abrir; });
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    function aoReceber(e: MessageEvent) {
      const d = e.data as { tipo?: unknown; deepLink?: unknown; eventId?: unknown } | null;
      if (!d || d.tipo !== "abrir" || typeof d.deepLink !== "string") return;
      const destino = validarDeepLink(d.deepLink, window.location.origin);
      if (typeof d.eventId === "string" && d.eventId) registrarCliqueDoAviso(d.eventId);
      ref.current(destino);
    }
    navigator.serviceWorker.addEventListener("message", aoReceber);
    return () => navigator.serviceWorker.removeEventListener("message", aoReceber);
  }, []);
}
